import assert from 'node:assert/strict'
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initialFromExecutable, steamLibraries } from '../src/modules/runtime/discovery'
import { DEFAULT_HOTKEYS, hotkeyFromEvent, hotkeyLabel, readHotkeys } from '../src/modules/runtime/hotkeys'
import { parsePosition, parseRouteRequest, parseRuntimeReply, runtimeCommand, type RuntimePayload } from '../src/modules/runtime/pipe'
import { RuntimeSession, type RuntimeAdapter } from '../src/modules/runtime/session'
import type { GameProcess, RuntimeReply, TeleportTarget } from '../src/modules/runtime/types'
import { readWaypoints } from '../src/modules/runtime/waypoints'

const game: GameProcess = { pid: 12345, executablePath: 'E:\\SteamLibrary\\steamapps\\common\\SnowRunner\\Sources\\Bin\\SnowRunner.exe', version: 'test', windowReady: true }
function reply(changes: Partial<RuntimeReply> = {}): RuntimeReply {
	return { status: 0, state: 3, flags: 1, hotkey: 0x24, lastCommand: 0, frames: '9007199254740993', report: 'Comprobación correcta: versión compatible.', ...changes }
}
function encode(value: RuntimeReply) {
	const report = Buffer.from(value.report)
	const bytes = Buffer.alloc(40 + report.length)
	for (const [index, field] of [0x4D545253, 2, value.status, value.state, value.flags, value.hotkey, value.lastCommand, report.length].entries()) bytes.writeUInt32LE(field, index * 4)
	bytes.writeBigUInt64LE(BigInt(value.frames), 32)
	report.copy(bytes, 40)
	return bytes
}

class FakeAdapter implements RuntimeAdapter {
	games: GameProcess[] = []
	current: RuntimeReply | null = null
	available = true
	attaches = 0
	detaches = 0
	rescans = 0
	attachFailure = false
	attachReply = reply()
	async findGames() { return this.games }
	async helperAvailable() { return this.available }
	async probe() { return this.current }
	async attach() {
		this.attaches++
		if (this.attachFailure) throw new Error('No se pudo conectar')
		this.current = this.attachReply
		return true
	}
	async command(_pid: number, opcode: number, argument = 0) {
		if (opcode === 3) {
			this.detaches++
			this.current = null
			return reply({ state: 5, flags: 8 })
		}
		if (opcode === 4) { this.rescans++; return this.current = reply({ state: 0, flags: 0 }) }
		assert.equal(opcode, 1)
		return this.current = reply({ flags: argument ? 3 : 1 })
	}
}

assert.deepEqual(steamLibraries('"path" "C:\\\\Program Files (x86)\\\\Steam"\n"path" "E:\\\\Mi biblioteca"'), ['C:\\Program Files (x86)\\Steam', 'E:\\Mi biblioteca'])
assert.equal(initialFromExecutable(game.executablePath), 'E:\\SteamLibrary\\steamapps\\common\\SnowRunner\\preload\\paks\\client\\initial.pak')
assert.equal(initialFromExecutable('E:/SteamLibrary/steamapps/common/SnowRunner/Sources/Bin/SnowRunner.exe'), initialFromExecutable(game.executablePath))
assert.equal(initialFromExecutable('E:\\Other\\SnowRunnerEditor.exe'), null)
assert.equal(initialFromExecutable('E:\\Other\\SnowRunner.exe'), null)

const encoded = encode(reply())
for (let length = 0; length < encoded.length; length++) assert.equal(parseRuntimeReply(encoded.subarray(0, length)), null)
assert.deepEqual(parseRuntimeReply(encoded), reply())
const invalidMagic = Buffer.from(encoded); invalidMagic.writeUInt32LE(0, 0)
assert.throws(() => parseRuntimeReply(invalidMagic), /otra versión/)
const staleVersion = Buffer.from(encoded); staleVersion.writeUInt32LE(1, 4)
assert.throws(() => parseRuntimeReply(staleVersion), /otra versión/)
const oversized = Buffer.from(encoded); oversized.writeUInt32LE(65537, 28)
assert.throws(() => parseRuntimeReply(oversized), /demasiado grande/)
assert.throws(() => parseRuntimeReply(Buffer.concat([encoded, Buffer.alloc(1)])), /inválida/)
await assert.rejects(runtimeCommand(-1, 0), /inválido/)
const target = { level: 'level_us_01_02', x: 300, y: 75, z: -150 }
await assert.rejects(runtimeCommand(1, 9, 0, { ...target, x: Infinity }), /destino no es válido/)
assert.deepEqual(parsePosition('nav1 level_us_01_02 300 75 -150 0.98 1'), { ...target, up: 0.98, hasTrailer: true })
assert.throws(() => parsePosition('nav1 level_us_01_02 300 NaN -150 0.98 1'), /posición válida/)
assert.deepEqual(readHotkeys(DEFAULT_HOTKEYS), DEFAULT_HOTKEYS)
assert.equal(readHotkeys({ ...DEFAULT_HOTKEYS, tools: DEFAULT_HOTKEYS.cargo }), null)
assert.equal(hotkeyLabel(DEFAULT_HOTKEYS.cargo), 'Mayús + Inicio')
assert.equal(hotkeyFromEvent({
	code: 'Digit1', key: '!', shiftKey: true, getModifierState: () => false
} as unknown as KeyboardEvent), 0x131)
assert.deepEqual(parseRouteRequest('pick1 47 level_us_01_02 300 75 -150 1 0'),
	{ ticket: 47, position: { ...target, up: 1, hasTrailer: false } })
assert.equal(parseRouteRequest(''), null)
assert.throws(() => parseRouteRequest('pick1 4294967296 level_us_01_02 300 75 -150 1 0'), /inválida/)

// Exercise the real Windows named-pipe client with deliberately split packets.
if (process.platform === 'win32') {
	let pipePid = 1000000 + (process.pid * 100)
	for (const { truncated, destination } of [{ truncated: false }, { truncated: true }, { truncated: false, destination: target }]) {
		const id = pipePid++
		const server = createServer(socket => {
			let request = Buffer.alloc(0)
			socket.on('data', chunk => {
				request = Buffer.concat([request, chunk])
				if (request.length < (destination ? 60 : 16)) return
				assert.equal(request.readUInt32LE(0), 0x4D545253)
				assert.equal(request.readUInt32LE(4), 2)
				assert.equal(request.readUInt32LE(8), destination ? 9 : 1)
				assert.equal(request.readUInt32LE(12), 1)
				if (destination) {
					assert.equal(request.toString('ascii', 16, 16 + destination.level.length), destination.level)
					assert.equal(request[16 + destination.level.length], 0)
					assert.deepEqual([48, 52, 56].map(offset => request.readFloatLE(offset)), [destination.x, destination.y, destination.z])
				}
				socket.write(encoded.subarray(0, 17))
				if (truncated) socket.end()
				else setTimeout(() => { socket.end(encoded.subarray(17)) }, 15)
			})
		})
		await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(`\\\\.\\pipe\\srtm-${id}`, resolve) })
		try {
			if (truncated) await assert.rejects(runtimeCommand(id, 1, 1), /antes de recibir/)
			else assert.deepEqual(await runtimeCommand(id, destination ? 9 : 1, 1, destination), reply())
		} finally { await new Promise<void>(resolve => server.close(() => resolve())) }
	}
}

{
	const adapter = new FakeAdapter()
	const flags = 1 | 128 | 256
	let hotkeys = { ...DEFAULT_HOTKEYS, tools: 0x78 }
	let routeLoads = 0
	let delivered = false
	adapter.games = [game]
	adapter.current = reply({ flags })
	adapter.command = async (pid: number, opcode: number, argument = 0, payload?: RuntimePayload) => {
		assert.equal(pid, game.pid)
		if (opcode === 10) {
			assert.deepEqual(payload, hotkeys)
			return reply({ flags })
		}
		if (opcode === 11) return reply({ flags, report: delivered ? '' : 'pick1 47 level_us_01_02 300 75 -150 1 0' })
		assert.equal(opcode, 12)
		assert.equal(argument, 47)
		assert.deepEqual(payload, { level: target.level, points: [{ number: 2, target }] })
		delivered = true
		return reply({ flags })
	}
	const session = new RuntimeSession(adapter, () => true, undefined, () => hotkeys)
	assert.equal((await session.refresh()).inGameTeleportAvailable, true)
	assert.equal(session.snapshot().hotkeys.tools, 0x78)
	hotkeys = { ...hotkeys, tools: 0x79 }
	assert.equal((await session.updateHotkeys()).hotkeys.tools, 0x79)
	const load = async () => { routeLoads++; return [{ number: 2, target }] }
	await Promise.all([session.serviceRouteRequest(load), session.serviceRouteRequest(load)])
	await session.serviceRouteRequest(load)
	assert.equal(routeLoads, 1)
	assert.equal(delivered, true)
}

{
	const directory = await mkdtemp(join(tmpdir(), 'snowrunner-route-'))
	const primary = join(directory, 'CompleteSave.cfg')
	const secondary = join(directory, 'CompleteSave1.cfg')
	const save = (name: string, time: string, level: string, x: number) => JSON.stringify({
		[name]: { SslValue: { lastLoadedLevel: level, saveId: 9, saveTime: { timestamp: time }, waypoints: {
			[level]: [{ point: { x, y: 0.5, z: -1 } }, { point: { x: null, y: 0, z: 0 } }]
		} } }
	}) + '\0'
	try {
		await writeFile(primary, save('CompleteSave', '0x1234', target.level, 2))
		await writeFile(secondary, save('CompleteSave1', '0x1222', target.level, 3))
		const points = await readWaypoints(directory, { ...target, x: 0, z: 0 })
		assert.equal(points.length, 1)
		assert.deepEqual(points[0].target, target)
		assert.equal(points[0].distance, 335)
		assert.match(points[0].id, /^[0-9a-f]{24}$/)
		await writeFile(secondary, save('CompleteSave1', '0x1235', 'level_us_01_01', 3))
		await assert.rejects(readWaypoints(directory, target), /guarde tu campaña en este mapa/)
		await writeFile(secondary, save('CompleteSave1', '0x1235', target.level, 3))
		assert.notEqual((await readWaypoints(directory, target))[0].id, points[0].id)
	} finally {
		await Promise.all([unlink(primary).catch(() => {}), unlink(secondary).catch(() => {})])
		await rmdir(directory)
	}
}

{
	const adapter = new FakeAdapter()
	const capabilities = 1 | 64 | 128
	const anchors: number[] = []
	let selectedAnchor: 'center' | 'left' = 'center'
	adapter.games = [game]
	adapter.current = reply({ flags: capabilities })
	adapter.command = async (_pid: number, opcode: number, argument = 0, destination?: TeleportTarget) => {
		if (opcode === 6) { anchors.push(argument); return reply({ flags: capabilities }) }
		if (opcode === 9) assert.deepEqual(destination, target)
		assert([7, 8, 9].includes(opcode))
		return reply({ flags: capabilities, lastCommand: opcode === 7 ? 10 : 0, report: 'nav1 level_us_01_02 300 75 -150 1 1' })
	}
	const session = new RuntimeSession(adapter, () => true, () => selectedAnchor)
	assert.equal((await session.refresh()).vehicleActionsAvailable, true)
	assert.deepEqual(anchors, [2])
	selectedAnchor = 'left'
	assert.equal((await session.updateMenuAnchor()).menuAnchor, 'left')
	assert.match(await session.upright(), /ya están derechos/)
	assert.deepEqual((await session.teleport(target, game.pid)).position, { ...target, up: 1, hasTrailer: true })
	await assert.rejects(session.teleport(target, game.pid + 1), /cambió de sesión/)
	assert.deepEqual(anchors, [2, 1])
}

{
	const adapter = new FakeAdapter()
	let automatic = true
	let releaseDiscovery: (() => void) | undefined
	adapter.findGames = async () => {
		if (!releaseDiscovery) await new Promise<void>(resolve => { releaseDiscovery = resolve })
		return [game]
	}
	const session = new RuntimeSession(adapter, () => automatic)
	const poll = session.refresh()
	await Promise.resolve()
	automatic = false
	const updated = session.updateAutoConnect()
	releaseDiscovery?.()
	await poll
	assert.equal((await updated).autoConnect, false, 'A preference change must read the new value after any in-flight poll')
}

{
	const adapter = new FakeAdapter()
	const session = new RuntimeSession(adapter, () => true)
	assert.equal((await session.refresh()).phase, 'waiting')
	adapter.games = [{ ...game, windowReady: false }]
	assert.equal((await session.refresh()).phase, 'detected')
	assert.equal(adapter.attaches, 0)
	adapter.games = [game]
	await Promise.all([session.refresh(), session.refresh(), session.refresh()])
	assert.equal(adapter.attaches, 1, 'Concurrent polls must not inject twice')
	assert.equal(session.snapshot().phase, 'ready')
	assert.equal((await session.setMenu(true)).menuEnabled, true)
	assert.equal((await session.disconnect()).phase, 'disconnected')
	await session.refresh()
	assert.equal(adapter.attaches, 1, 'Manual disconnect must last for this process')
	assert.equal(adapter.detaches, 1)
	adapter.games = [{ ...game, pid: game.pid + 1 }]
	assert.equal((await session.refresh()).phase, 'ready')
	assert.equal(adapter.attaches, 2, 'A restarted game must reconnect')
	adapter.games = []
	adapter.current = null
	assert.equal((await session.refresh()).phase, 'waiting')
	assert.equal(session.snapshot().menuEnabled, false)
	await session.stop()
	assert.equal(adapter.detaches, 1, 'A closed game has no module to detach')
}
{
	const adapter = new FakeAdapter()
	adapter.games = [game]; adapter.current = reply()
	const session = new RuntimeSession(adapter, () => true)
	await session.refresh()
	assert.equal(adapter.attaches, 0)
	await session.stop()
	assert.equal(adapter.detaches, 0, 'Never unload a module owned by another tool')
}
{
	const adapter = new FakeAdapter(); adapter.games = [game]
	const session = new RuntimeSession(adapter, () => false)
	assert.equal((await session.refresh()).phase, 'detected')
	assert.equal(adapter.attaches, 0)
	assert.equal((await session.connect()).phase, 'ready')
	await session.stop()
	assert.equal(adapter.detaches, 1)
}
{
	const adapter = new FakeAdapter(); adapter.games = [game]; adapter.attachReply = reply({ state: 1, flags: 0 })
	const session = new RuntimeSession(adapter, () => true)
	assert.equal((await session.refresh()).phase, 'unsupported')
	await session.refresh()
	assert.equal(adapter.attaches, 1)
	await assert.rejects(session.setMenu(true), /conexión esté lista/)
	await session.connect()
	assert.equal(adapter.rescans, 1)
	assert.equal(session.snapshot().phase, 'scanning')
	await session.stop()
}
{
	const adapter = new FakeAdapter(); adapter.games = [game]; adapter.available = false
	const session = new RuntimeSession(adapter, () => true)
	assert.equal((await session.refresh()).phase, 'detected')
	assert.equal(adapter.attaches, 0)
	await assert.rejects(session.connect(), /Reinstala/)
	adapter.available = true; adapter.attachFailure = true
	assert.equal((await session.refresh()).phase, 'error')
	await session.refresh()
	assert.equal(adapter.attaches, 1, 'A failed injection must not retry indefinitely')
	adapter.attachFailure = false
	assert.equal((await session.connect()).phase, 'ready')
	adapter.current = null
	assert.equal((await session.refresh()).phase, 'detected', 'A vanished pipe must not remain connected')
	await assert.rejects(session.setMenu(true), /conexión esté lista/)
}
{
	const adapter = new FakeAdapter(); adapter.games = [game, { ...game, pid: game.pid + 1 }]
	const session = new RuntimeSession(adapter, () => true)
	assert.equal((await session.refresh()).phase, 'error')
	assert.equal(adapter.attaches, 0)
}
{
	const adapter = new FakeAdapter(); adapter.games = [game]
	const session = new RuntimeSession(adapter, () => true)
	await session.refresh()
	adapter.command = async () => reply({ status: 3, lastCommand: 3 })
	await assert.rejects(session.setMenu(true), /Carga una partida/)
	assert.equal(session.snapshot().menuEnabled, false, 'A refused command must not show the menu as open')
}

console.log('Runtime: instalación, protocolo real, compatibilidad, desconexión y reinicio verificados.')
