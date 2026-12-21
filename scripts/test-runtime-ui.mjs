import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Run against an explicitly started test instance; never start or close the game.
// SNOWRUNNER_CDP_PORT defaults to 9346. The game's save need not be modified.
const port = Number(process.env.SNOWRUNNER_CDP_PORT || 9346)
const root = dirname(dirname(fileURLToPath(import.meta.url)))
const output = join(root, '.vite', 'runtime-ui')
const uiOnly = process.env.SNOWRUNNER_RUNTIME_UI_ONLY === '1'
await mkdir(output, { recursive: true })
const pages = await fetch(`http://127.0.0.1:${port}/json`).then(response => response.json())
const target = pages.find(page => page.type === 'page')
assert(target?.webSocketDebuggerUrl, 'Start a packaged Studio test instance with --remote-debugging-port=9346 first.')
const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }) })
const pending = new Map()
let sequence = 0
socket.addEventListener('message', event => {
  const message = JSON.parse(event.data)
  const request = pending.get(message.id)
  if (!request) return
  pending.delete(message.id)
  clearTimeout(request.timer)
  if (message.error) request.reject(new Error(message.error.message))
  else request.resolve(message.result)
})
const call = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++sequence
  const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timeout: ${method}`)) }, 25000)
  pending.set(id, { resolve, reject, timer })
  socket.send(JSON.stringify({ id, method, params }))
})
const evaluate = async expression => {
  const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.exception?.value || result.exceptionDetails.text)
  return result.result.value
}
const invoke = (name, ...args) => evaluate(`window.__runtimeSmokeCall(${JSON.stringify(name)}, ${JSON.stringify(args)})`)
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
const waitFor = async (predicate, snapshot = () => invoke('Runtime/getStatus')) => {
  for (let attempt = 0; attempt < 60; attempt++) {
    const state = await snapshot()
    if (predicate(state)) return state
    await pause(250)
  }
  throw new Error('Runtime did not reach the expected state')
}

let originalAutomatic
let originalMenu
try {
  await evaluate(`window.__runtimeSmokeCall = (name, args) => {
    const provider = window.__provider__;
    const id = 'runtime-smoke-' + crypto.randomUUID();
    const result = provider.entities.functions[name](id, args);
    if (result.error) throw new Error(result.error);
    return result.promiseChannel
      ? new Promise((resolve, reject) => provider.waitPromise(result.promiseChannel, resolve, reject, id))
      : result.value;
  }`)
  const initial = uiOnly ? await invoke('Runtime/getStatus') : await waitFor(state => state.phase === 'ready')
  originalAutomatic = initial.autoConnect
  originalMenu = initial.menuEnabled
  if (!uiOnly) {
  assert(initial.helperAvailable)
  assert(initial.game?.pid > 0)
  assert.match(initial.diagnostics, /Supported: every signature resolved/)
  assert.match(await invoke('Runtime/detectInstallation'), /initial\.pak$/)

  // Guard is checked before creating a marker or replacing an archive.
  await assert.rejects(invoke('Archive/updateFiles'), /Cierra SnowRunner/)
  await assert.rejects(invoke('InitialBackup/recoverFromIt'), /Cierra SnowRunner/)

  const disconnected = await invoke('Runtime/disconnect')
  assert.equal(disconnected.phase, 'disconnected')
  await pause(3300)
  assert.equal((await invoke('Runtime/getStatus')).phase, 'disconnected')
  await invoke('Runtime/connect')
  const reconnected = await waitFor(state => state.phase === 'ready')
  assert.equal(reconnected.game.pid, initial.game.pid)
  await invoke('Runtime/setAutoConnect', false)
  assert.equal((await invoke('Runtime/getStatus')).autoConnect, false)
  await invoke('Runtime/setAutoConnect', originalAutomatic)
  }

  await waitFor(Boolean, () => evaluate(`Boolean(document.querySelector('[data-runtime-open]'))`))
  await evaluate(`document.querySelector('[data-runtime-open]').click()`)
  await pause(250)
  if (!uiOnly) {
  await waitFor(text => /SnowRunner conectado/.test(text ?? ''), () => evaluate(`document.querySelector('[data-runtime-status]')?.innerText`))
  await invoke('Runtime/setMenu', false)
  await waitFor(text => /Abrir herramientas/.test(text ?? ''), () => evaluate(`document.querySelector('[data-runtime-menu]')?.innerText`))
  await evaluate(`document.querySelector('[data-runtime-menu]').click()`)
  await waitFor(state => state.menuEnabled)
  await waitFor(text => /Ocultar herramientas/.test(text ?? ''), () => evaluate(`document.querySelector('[data-runtime-menu]')?.innerText`))
  assert.equal(await evaluate(`Boolean(document.querySelector('.runtime-error'))`), false)
  }

  const layouts = []
  {
    const layout = await evaluate(`(() => {
      const drawer = document.querySelector('.runtime-drawer').getBoundingClientRect();
      const button = document.querySelector('[data-runtime-menu]').getBoundingClientRect();
      return { width: innerWidth, drawer: {left:drawer.left,right:drawer.right}, button:{left:button.left,right:button.right}, horizontal:document.documentElement.scrollWidth };
    })()`)
    assert(layout.drawer.left >= -1 && layout.drawer.right <= layout.width + 1)
    assert(layout.button.left >= -1 && layout.button.right <= layout.width + 1)
    const shot = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    await writeFile(join(output, 'panel.png'), Buffer.from(shot.data, 'base64'))
    layouts.push(layout)
  }
  await writeFile(join(output, 'results.json'), JSON.stringify({ build: initial.game?.version, connected: !uiOnly, disconnected: !uiOnly, reconnected: !uiOnly, archiveWritesBlocked: !uiOnly, layouts }, null, 2))
  console.log(uiOnly ? 'Runtime UI: panel y controles verificados.' : `Runtime UI: conexión real ${initial.game.version}, desconexión, reconexión, menú y guardas verificados.`)
} finally {
  if (!uiOnly && originalAutomatic !== undefined) await invoke('Runtime/setAutoConnect', originalAutomatic).catch(() => {})
  if (!uiOnly && originalMenu !== undefined) await invoke('Runtime/setMenu', originalMenu).catch(() => {})
  socket.close()
}
