import { app } from 'electron'
import { execFile } from 'node:child_process'
import { access, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { join, resolve, win32 } from 'node:path'
import { promisify } from 'node:util'
import { di } from '@utilities/di/container'
import { CONFIG_MANAGER_TOKEN, CONFIG_TOKEN } from '@utilities/di/main/tokens'
import { firstExisting, initialFromExecutable, initialInSteam } from './discovery'
import { CargoInstaller } from './cargo'
import { DEFAULT_HOTKEYS, readHotkeys } from './hotkeys'
import { runtimeCommand } from './pipe'
import { isMenuAnchor, RuntimeSession } from './session'
import { DEFAULT_MENU_ANCHOR } from './types'
import type { GameProcess, IMainRuntime, MenuAnchor, RuntimeHotkeys, RuntimeReply, TeleportTarget } from './types'
import { readWaypoints } from './waypoints'

const execute = promisify(execFile)
const powerShell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

export async function findSnowRunnerProcesses(): Promise<GameProcess[]> {
	if (process.platform !== 'win32') return []
	const script = `[Console]::OutputEncoding = [Text.UTF8Encoding]::new(); @((Get-Process -Name SnowRunner -ErrorAction SilentlyContinue) | ForEach-Object {
		$exePath = ''; $buildVersion = ''
		try { $exePath = $_.Path; $buildVersion = $_.MainModule.FileVersionInfo.ProductVersion } catch {}
		@{ pid = $_.Id; executablePath = $exePath; version = $buildVersion; windowReady = ($_.MainWindowHandle -ne 0) }
	}) | ConvertTo-Json -Compress`
	const { stdout } = await execute(powerShell, ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 6000, maxBuffer: 64 * 1024 })
	if (!stdout.trim()) return []
	const parsed = JSON.parse(stdout)
	const games: GameProcess[] = Array.isArray(parsed) ? parsed : [parsed]
	if (games.some(game => !Number.isSafeInteger(game.pid) || game.pid <= 0)) throw new Error('No se pudo identificar el proceso de SnowRunner.')
	return games
}

async function available(path: string) { try { await access(path); return true } catch { return false } }

async function steamRoots(): Promise<string[]> {
	const fallback = win32.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam')
	const { stdout } = await execute('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true, timeout: 4000 })
		.catch(() => ({ stdout: '' }))
	const match = stdout.match(/SteamPath\s+REG_SZ\s+(.+)/i)
	return [...new Set(match ? [win32.normalize(match[1].trim()), fallback] : [fallback])]
}

async function steamSaveDirectory(): Promise<string> {
	const [{ stdout }, roots] = await Promise.all([
		execute('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam\\ActiveProcess', '/v', 'ActiveUser'], { windowsHide: true, timeout: 4000 })
			.catch(() => ({ stdout: '' })),
		steamRoots()
	])
	const account = parseInt(stdout.match(/ActiveUser\s+REG_DWORD\s+0x([0-9a-f]+)/i)?.[1] ?? '0', 16)
	const directory = account > 0 && account <= 0xffffffff
		? await firstExisting(roots.map(root => win32.join(root, 'userdata', String(account), '1465360', 'remote')))
		: null
	if (!directory) throw new Error('Abre Steam con la cuenta donde guardas esta campaña.')
	return directory
}

class NativeAdapter {
	private readonly root = app.isPackaged
		? join(process.resourcesPath, '.runtime-tools')
		: resolve(__dirname, '../../.runtime-tools')
	private readonly injector = join(this.root, 'srtm-inject.exe')
	private readonly module = join(this.root, 'srtm.dll')
	findGames = findSnowRunnerProcesses

	async helperAvailable() { return await available(this.injector) && await available(this.module) }

	async probe(pid: number): Promise<RuntimeReply | null> {
		try { return await runtimeCommand(pid, 0) } catch (error) {
			if (['ENOENT', 'ECONNREFUSED'].includes((error as NodeJS.ErrnoException).code || '')) return null
			throw error
		}
	}

	command = runtimeCommand

	async attach(game: GameProcess) {
		// The independent helper locates the game itself. Recheck that exactly the
		// same single process is running before invoking it, including after restart.
		const games = await this.findGames()
		if (games.length !== 1 || games[0].pid !== game.pid) throw new Error('SnowRunner cambió de proceso. Vuelve a conectar.')
		try {
			// MSIX hosts can redirect LocalAppData into their private package cache.
			// The game has a different filesystem view, so LoadLibrary must receive
			// the physical path returned by the native Windows realpath API.
			const injector = realpathSync.native(this.injector)
			// Keep the mapped DLL outside the version directory. Squirrel can then
			// replace Studio even if the game still holds the previous module.
			const moduleBytes = await readFile(this.module)
			const checksum = createHash('sha256').update(moduleBytes).digest('hex')
			const directory = join(app.getPath('userData'), 'runtime-modules')
			const cachedModule = join(directory, `${checksum}.dll`)
			await mkdir(directory, { recursive: true })
			await writeFile(cachedModule, moduleBytes, { flag: 'wx' }).catch(error => {
				if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
			})
			if (!(await readFile(cachedModule)).equals(moduleBytes)) throw new Error('El componente de conexión en caché no coincide con el incluido en Studio.')
			const modulePath = realpathSync.native(cachedModule)
			await execute(injector, [modulePath], { windowsHide: true, timeout: 15000, maxBuffer: 64 * 1024 })
		} catch (error) {
			if (await this.probe(game.pid)) return false
			const detail = (error as { stdout?: string }).stdout?.trim()
			throw new Error(detail || 'No se pudo conectar con SnowRunner. Ejecuta el juego y Studio con el mismo nivel de permisos.', { cause: error })
		}
		return true
	}
}

export class Runtime implements IMainRuntime {
	private readonly session = new RuntimeSession(
		new NativeAdapter(),
		() => di.resolve(CONFIG_TOKEN).runtimeAutoConnect,
		() => {
			const anchor = di.resolve(CONFIG_TOKEN).runtimeMenuAnchor
			return isMenuAnchor(anchor) ? anchor : DEFAULT_MENU_ANCHOR
		},
		() => readHotkeys(di.resolve(CONFIG_TOKEN).runtimeHotkeys) ?? { ...DEFAULT_HOTKEYS }
	)
	private readonly cargo = new CargoInstaller(() => this.assertGameClosed())
	private timer?: ReturnType<typeof setInterval>
	private routeTimer?: ReturnType<typeof setInterval>

	start() {
		if (this.timer) return
		void this.session.refresh()
		this.timer = setInterval(() => { void this.session.refresh() }, 3000)
		this.timer.unref()
		this.routeTimer = setInterval(() => {
			void this.session.serviceRouteRequest(position => this.loadWaypoints(position)).catch(() => undefined)
		}, 500)
		this.routeTimer.unref()
	}

	async stop() {
		clearInterval(this.timer)
		clearInterval(this.routeTimer)
		this.timer = undefined
		this.routeTimer = undefined
		await this.session.stop()
	}

	async getStatus() { return this.session.snapshot() }
	connect() { return this.session.connect() }
	disconnect() { return this.session.disconnect() }
	getCargoStatus() { return this.cargo.status(di.resolve(CONFIG_TOKEN).initialPath || undefined) }
	prepareCargo() { return this.cargo.install(di.resolve(CONFIG_TOKEN).initialPath || undefined) }
	async openCargo() {
		const status = await this.getCargoStatus()
		if (status.phase !== 'installed') throw new Error(status.message)
		return this.session.openCargo()
	}
	setMenu(enabled: boolean) {
		if (typeof enabled !== 'boolean') throw new Error('Acción de herramientas inválida.')
		return this.session.setMenu(enabled)
	}

	async setMenuAnchor(anchor: MenuAnchor) {
		if (!isMenuAnchor(anchor)) throw new Error('Posición de herramientas inválida.')
		di.resolve(CONFIG_TOKEN).runtimeMenuAnchor = anchor
		await di.resolve(CONFIG_MANAGER_TOKEN).save()
		return this.session.updateMenuAnchor()
	}

	async setHotkeys(hotkeys: RuntimeHotkeys) {
		const configured = readHotkeys(hotkeys)
		if (!configured) throw new Error('Asigna un atajo válido y distinto a cada acción.')
		di.resolve(CONFIG_TOKEN).runtimeHotkeys = configured
		await di.resolve(CONFIG_MANAGER_TOKEN).save()
		return this.session.updateHotkeys()
	}

	upright() { return this.session.upright() }

	async getWaypoints() {
		const { position } = await this.session.navigation()
		const waypoints = await this.loadWaypoints(position)
		return waypoints.map(({ id, number, distance }) => ({ id, number, distance }))
	}

	async teleportToWaypoint(id: string) {
		if (typeof id !== 'string' || !/^[0-9a-f]{24}$/.test(id)) throw new Error('Elige un punto de la ruta.')
		const { pid, position } = await this.session.navigation()
		const waypoint = (await this.loadWaypoints(position)).find(candidate => candidate.id === id)
		if (!waypoint) throw new Error('El punto cambió. Vuelve a leer la ruta y elige el destino otra vez.')
		const { position: arrived } = await this.session.teleport(waypoint.target, pid)
		return arrived.hasTrailer
			? `Camión y remolque teletransportados al punto ${waypoint.number}.`
			: `Camión teletransportado al punto ${waypoint.number}.`
	}

	private async loadWaypoints(position: TeleportTarget) {
		return readWaypoints(await steamSaveDirectory(), position)
	}

	async setAutoConnect(enabled: boolean) {
		if (typeof enabled !== 'boolean') throw new Error('Preferencia de conexión inválida.')
		di.resolve(CONFIG_TOKEN).runtimeAutoConnect = enabled
		await di.resolve(CONFIG_MANAGER_TOKEN).save()
		return this.session.updateAutoConnect()
	}

	async assertGameClosed() {
		if ((await findSnowRunnerProcesses()).length) throw new Error('Cierra SnowRunner para guardar cambios en sus archivos. Las herramientas están disponibles en Partida en vivo.')
	}

	async detectInstallation(): Promise<string | null> {
		const games = await findSnowRunnerProcesses().catch(() => [])
		const running = await firstExisting(games.flatMap(game => {
			const path = initialFromExecutable(game.executablePath || '')
			return path ? [path] : []
		}))
		if (running) return running

		for (const root of await steamRoots()) {
			const path = await initialInSteam(root)
			if (path) return path
		}

		// Epic stores installation roots in per-game manifests.
		const epic = win32.join(process.env.ProgramData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests')
		try {
			for (const file of await readdir(epic)) {
				if (!file.endsWith('.item')) continue
				try {
					const manifest = JSON.parse(await readFile(win32.join(epic, file), 'utf8'))
					if (!/snowrunner/i.test(manifest.DisplayName || '') || typeof manifest.InstallLocation !== 'string') continue
					const path = await firstExisting([win32.join(manifest.InstallLocation, 'preload', 'paks', 'client', 'initial.pak')])
					if (path) return path
				} catch { /* Ignore incomplete manifests. */ }
			}
		} catch { /* Epic may not be installed. */ }
		return null
	}
}
