import { DEFAULT_HOTKEYS, hotkeyLabel } from './hotkeys'
import { parsePosition, parseRouteRequest } from './pipe'
import type { RuntimePayload } from './pipe'
import { DEFAULT_MENU_ANCHOR } from './types'
import type { GameProcess, MenuAnchor, RouteDelivery, RuntimeHotkeys, RuntimeReply, RuntimeStatus, TeleportTarget } from './types'

const ANCHOR_ARGUMENT: Record<MenuAnchor, number> = { right: 0, left: 1, center: 2, 'above-handbrake': 3 }

export function isMenuAnchor(value: unknown): value is MenuAnchor {
	return typeof value === 'string' && Object.hasOwn(ANCHOR_ARGUMENT, value)
}

export interface RuntimeAdapter {
	findGames(): Promise<GameProcess[]>
	helperAvailable(): Promise<boolean>
	probe(pid: number): Promise<RuntimeReply | null>
	/** True only when this caller actually loaded the module. */
	attach(game: GameProcess): Promise<boolean>
	command(pid: number, opcode: number, argument?: number, payload?: RuntimePayload): Promise<RuntimeReply>
}

/** Serializes lifecycle changes so polling cannot race injection or detach. */
export class RuntimeSession {
	private state: RuntimeStatus = {
		phase: 'waiting', game: null, menuEnabled: false, cargoShortcut: false, autoConnect: true,
		menuAnchor: DEFAULT_MENU_ANCHOR, menuAnchorAvailable: false, vehicleActionsAvailable: false,
		hotkeys: { ...DEFAULT_HOTKEYS }, hotkeysAvailable: false, inGameTeleportAvailable: false,
		helperAvailable: false, message: 'Esperando a SnowRunner…', diagnostics: ''
	}
	private attemptedPid?: number
	private disconnectedPid?: number
	private ownedPid?: number
	private appliedAnchor?: MenuAnchor
	private appliedHotkeys?: string
	private tail: Promise<unknown> = Promise.resolve()
	private refreshing?: Promise<RuntimeStatus>
	private servicingRoute?: Promise<void>
	private stopping = false

	constructor(
		private readonly adapter: RuntimeAdapter,
		private readonly autoConnect: () => boolean,
		private readonly menuAnchor: () => MenuAnchor = () => DEFAULT_MENU_ANCHOR,
		private readonly hotkeys: () => RuntimeHotkeys = () => ({ ...DEFAULT_HOTKEYS })
	) {}

	snapshot(): RuntimeStatus {
		return { ...this.state, hotkeys: { ...this.state.hotkeys }, game: this.state.game ? { ...this.state.game } : null }
	}

	refresh(): Promise<RuntimeStatus> {
		if (this.refreshing) return this.refreshing
		this.refreshing = this.exclusive(() => this.refreshNow()).finally(() => { this.refreshing = undefined })
		return this.refreshing
	}

	updateAutoConnect(): Promise<RuntimeStatus> {
		return this.exclusive(() => this.refreshNow())
	}

	connect(): Promise<RuntimeStatus> {
		return this.exclusive(async () => {
			await this.refreshNow(false)
			if (!this.state.game) throw new Error('Abre SnowRunner y carga tu partida.')
			this.disconnectedPid = undefined
			await this.attachNow()
			await this.applyMenuAnchor()
			await this.applyHotkeys()
			return this.snapshot()
		})
	}

	disconnect(): Promise<RuntimeStatus> {
		return this.exclusive(async () => {
			const pid = this.state.game?.pid
			this.disconnectedPid = pid
			if (pid && this.ownedPid === pid) await this.detachNow(pid)
			else if (pid && this.state.phase === 'ready' && this.state.menuEnabled) this.applyReply(await this.adapter.command(pid, 1, 0))
			this.state.phase = pid ? 'disconnected' : 'waiting'
			this.state.menuEnabled = false
			this.clearCapabilities()
			this.state.message = pid ? 'Conexión desactivada para esta sesión.' : 'Esperando a SnowRunner…'
			return this.snapshot()
		})
	}

	setMenu(enabled: boolean): Promise<RuntimeStatus> {
		return this.exclusive(async () => {
			await this.refreshNow(false)
			if (!this.state.game || this.state.phase !== 'ready') throw new Error('Espera a que la conexión esté lista y carga una partida.')
			const reply = await this.adapter.command(this.state.game.pid, 1, Number(enabled))
			this.applyReply(reply)
			if (reply.status !== 0) {
				const messages: Record<number, string> = {
					3: 'Carga una partida y selecciona un camión fuera del taller.',
					4: 'El juego ya tiene abierto su propio menú de herramientas.',
					5: 'Este menú pertenece al propio juego u otra herramienta.',
					8: 'Hay otra acción en curso. Vuelve a intentarlo.',
					9: 'Vuelve a la ventana de SnowRunner para que procese la acción.'
				}
				throw new Error(messages[reply.lastCommand] ?? 'SnowRunner no pudo cambiar el menú. Consulta los detalles de conexión.')
			}
			return this.snapshot()
		})
	}

	openCargo(): Promise<RuntimeStatus> {
		return this.exclusive(async () => {
			await this.refreshNow(false)
			if (!this.state.game || this.state.phase !== 'ready' || !this.state.cargoShortcut) {
				throw new Error('Conecta Studio con la versión compatible de SnowRunner.')
			}
			const reply = await this.adapter.command(this.state.game.pid, 5)
			this.applyReply(reply)
			if (reply.status !== 0) {
				if (reply.lastCommand === 3) throw new Error('Selecciona un camión en el mapa de tu campaña individual.')
				if (reply.lastCommand === 6) throw new Error('SnowRunner no abrió Cargas. Comprueba que el vehículo admita mercancía y que hayas abierto el juego después de prepararlo.')
				throw new Error('No se pudo abrir Cargas. Vuelve al camión en SnowRunner e inténtalo de nuevo.')
			}
			return this.snapshot()
		})
	}

	updateMenuAnchor(): Promise<RuntimeStatus> {
		return this.exclusive(async () => {
			if (!await this.applyMenuAnchor()) throw new Error('SnowRunner no pudo colocar el menú. Vuelve a la ventana del juego.')
			return this.snapshot()
		})
	}

	updateHotkeys(): Promise<RuntimeStatus> {
		return this.exclusive(async () => {
			if (!await this.applyHotkeys()) throw new Error('SnowRunner no pudo aplicar los atajos. Vuelve a conectar Studio.')
			return this.snapshot()
		})
	}

	serviceRouteRequest(load: (position: TeleportTarget) => Promise<RouteDelivery['points']>): Promise<void> {
		if (this.servicingRoute) return this.servicingRoute
		if (this.stopping || !this.state.inGameTeleportAvailable) return Promise.resolve()
		this.servicingRoute = this.exclusive(async () => {
			const pid = this.state.game?.pid
			if (!pid || this.state.phase !== 'ready' || !this.state.inGameTeleportAvailable || this.stopping) return
			const reply = await this.adapter.command(pid, 11)
			if (reply.status !== 0) return
			const request = parseRouteRequest(reply.report)
			if (!request) return
			const level = request.position.level
			const route: RouteDelivery = await load(request.position)
				.then(points => ({ level, points }))
				.catch(() => ({ level, points: [], unavailable: true }))
			await this.adapter.command(pid, 12, request.ticket, route)
		}).finally(() => { this.servicingRoute = undefined })
		return this.servicingRoute
	}

	navigation() { return this.vehicleCommand(8) }

	async upright() {
		const { position, reply } = await this.vehicleCommand(7)
		if (reply.lastCommand !== 10) return 'Camión enderezado en el mapa.'
		return position.hasTrailer ? 'El camión y su remolque ya están derechos.' : 'El camión ya está derecho.'
	}

	teleport(target: TeleportTarget, pid: number) { return this.vehicleCommand(9, target, pid) }

	async stop(): Promise<void> {
		this.stopping = true
		await this.exclusive(async () => {
			if (this.ownedPid) await this.detachNow(this.ownedPid)
		})
	}

	private exclusive<T>(action: () => Promise<T>): Promise<T> {
		const next = this.tail.then(action, action)
		this.tail = next.catch(() => undefined)
		return next
	}

	private async refreshNow(allowAttach = true): Promise<RuntimeStatus> {
		if (this.stopping) return this.snapshot()
		this.state.autoConnect = this.autoConnect()
		this.state.menuAnchor = this.menuAnchor()
		this.state.hotkeys = this.hotkeys()
		try {
			const games = await this.adapter.findGames()
			this.state.helperAvailable = await this.adapter.helperAvailable()
			if (games.length > 1) throw new Error('Hay varias instancias de SnowRunner. Deja abierta una sola para conectar.')
			const game = games[0] ?? null
			if (game?.pid !== this.state.game?.pid) {
				this.ownedPid = undefined
				this.attemptedPid = undefined
				this.disconnectedPid = undefined
				this.state.menuEnabled = false
				this.clearCapabilities()
				this.state.diagnostics = ''
			}
			this.state.game = game
			if (!game) {
				this.state.phase = 'waiting'
				this.state.message = 'Esperando a SnowRunner… Abre el juego cuando quieras.'
				return this.snapshot()
			}
			if (this.disconnectedPid === game.pid) return this.snapshot()
			const reply = await this.adapter.probe(game.pid)
			if (reply) this.applyReply(reply)
			else if (allowAttach && game.windowReady && this.state.autoConnect && this.attemptedPid !== game.pid && this.state.helperAvailable) await this.attachNow()
			else if (this.attemptedPid !== game.pid) {
				this.state.phase = 'detected'
				this.state.message = !game.windowReady ? 'SnowRunner está iniciando…' : this.state.helperAvailable ? 'SnowRunner detectado. Puedes conectar.' : 'Falta instalar el componente de conexión incluido con Studio.'
			} else if (this.state.phase === 'ready') {
				this.state.phase = 'detected'
				this.state.menuEnabled = false
				this.state.message = 'La conexión se ha cerrado. Puedes volver a conectar.'
				this.clearCapabilities()
			}
			// Keep status polling independent of a paused game's ability to move its menu.
			await this.applyMenuAnchor().catch(() => false)
			await this.applyHotkeys().catch(() => false)
		} catch (error) {
			this.state.phase = 'error'
			this.state.message = error instanceof Error ? error.message : String(error)
		}
		return this.snapshot()
	}

	private async attachNow() {
		const game = this.state.game!
		if (!game.windowReady) throw new Error('Espera a que SnowRunner termine de abrirse.')
		if (!this.state.helperAvailable) throw new Error('Reinstala Studio para recuperar su componente de conexión.')
		const existing = await this.adapter.probe(game.pid)
		if (existing) {
			this.applyReply(existing.state === 1 || existing.state === 2 ? await this.adapter.command(game.pid, 4) : existing)
			return
		}
		this.attemptedPid = game.pid
		this.state.phase = 'connecting'
		this.state.message = 'Conectando con SnowRunner…'
		try {
			if (await this.adapter.attach(game)) this.ownedPid = game.pid
			this.state.phase = 'scanning'
			this.state.message = 'Comprobando la versión del juego…'
			const reply = await this.adapter.probe(game.pid)
			if (reply) this.applyReply(reply)
		} catch (error) {
			this.state.phase = 'error'
			this.state.message = error instanceof Error ? error.message : String(error)
			throw error
		}
	}

	private applyReply(reply: RuntimeReply) {
		if (!reply.report.startsWith('nav1 ')) this.state.diagnostics = reply.report
		this.state.menuEnabled = Boolean(reply.flags & 2)
		if (reply.state === 3 && (reply.flags & 1)) {
			this.state.cargoShortcut = Boolean(reply.flags & 32)
			this.state.menuAnchorAvailable = Boolean(reply.flags & 64)
			this.state.vehicleActionsAvailable = Boolean(reply.flags & 128)
			this.state.hotkeysAvailable = Boolean(reply.flags & 256)
			this.state.inGameTeleportAvailable = this.state.hotkeysAvailable && this.state.vehicleActionsAvailable
			this.state.phase = 'ready'
			const tools = this.state.hotkeysAvailable ? this.state.hotkeys.tools : DEFAULT_HOTKEYS.tools
			this.state.message = this.state.menuEnabled ? 'Herramientas abiertas en SnowRunner.' : `Conectado. Pulsa ${hotkeyLabel(tools)} en SnowRunner.`
		} else if (reply.state === 0) {
			this.clearCapabilities()
			this.state.phase = 'scanning'
			this.state.message = 'Comprobando la versión del juego…'
		} else if (reply.state === 1) {
			this.clearCapabilities()
			this.state.phase = 'unsupported'
			this.state.message = 'Esta versión del juego necesita actualizar el componente de conexión.'
		} else {
			this.clearCapabilities()
			this.state.phase = 'error'
			this.state.message = 'La conexión no está disponible. Consulta los detalles o vuelve a conectar.'
		}
	}

	private clearCapabilities() {
		this.state.cargoShortcut = false
		this.state.menuAnchorAvailable = false
		this.state.vehicleActionsAvailable = false
		this.state.hotkeysAvailable = false
		this.state.inGameTeleportAvailable = false
		this.appliedAnchor = undefined
		this.appliedHotkeys = undefined
	}

	private async applyMenuAnchor(): Promise<boolean> {
		const anchor = this.state.menuAnchor = this.menuAnchor()
		if (!this.state.game || this.state.phase !== 'ready' || !this.state.menuAnchorAvailable || this.appliedAnchor === anchor) return true
		const reply = await this.adapter.command(this.state.game.pid, 6, ANCHOR_ARGUMENT[anchor])
		this.applyReply(reply)
		if (reply.status === 0) this.appliedAnchor = anchor
		return reply.status === 0
	}

	private async applyHotkeys(): Promise<boolean> {
		const hotkeys = this.state.hotkeys = this.hotkeys()
		if (!this.state.game || this.state.phase !== 'ready' || !this.state.hotkeysAvailable) return true
		const signature = JSON.stringify(hotkeys)
		if (this.appliedHotkeys === signature) return true
		const reply = await this.adapter.command(this.state.game.pid, 10, 0, hotkeys)
		this.applyReply(reply)
		if (reply.status === 0) this.appliedHotkeys = signature
		return reply.status === 0
	}

	private vehicleCommand(opcode: 7 | 8 | 9, target?: TeleportTarget, expectedPid?: number) {
		return this.exclusive(async () => {
			await this.refreshNow(false)
			const pid = this.state.game?.pid
			if (!pid || this.state.phase !== 'ready' || !this.state.vehicleActionsAvailable) {
				throw new Error('Conecta Studio con una versión compatible de SnowRunner.')
			}
			if (expectedPid !== undefined && expectedPid !== pid) throw new Error('SnowRunner cambió de sesión. Vuelve a leer la ruta.')
			const reply = await this.adapter.command(pid, opcode, 0, target)
			this.applyReply(reply)
			if (reply.status !== 0) {
				const messages: Record<number, string> = {
					3: 'Selecciona un camión en el mapa de tu campaña individual.',
					8: 'Hay otra acción en curso. Vuelve a intentarlo.',
					9: 'Vuelve a la ventana de SnowRunner para que procese la acción.',
					11: 'El destino ya no corresponde al mapa actual. Vuelve a leer la ruta.',
					12: 'Cierra Cargas antes de mover el camión.',
					13: 'SnowRunner no confirmó la posición del vehículo. Revísalo en el juego.'
				}
				throw new Error(messages[reply.lastCommand] ?? 'SnowRunner no pudo completar la acción.')
			}
			return { pid, position: parsePosition(reply.report), reply }
		})
	}

	private async detachNow(pid: number) {
		if (!await this.adapter.probe(pid)) { this.ownedPid = undefined; return }
		for (let attempt = 0; attempt < 3; attempt++) {
			const reply = await this.adapter.command(pid, 3)
			if (reply.state === 5 && !(reply.flags & 16)) { this.ownedPid = undefined; return }
			if (reply.state !== 5 || !(reply.flags & 16)) break
			await new Promise(resolve => setTimeout(resolve, 150))
		}
		throw new Error('No se pudo retirar la conexión. Cierra SnowRunner para terminar de desconectarla.')
	}
}
