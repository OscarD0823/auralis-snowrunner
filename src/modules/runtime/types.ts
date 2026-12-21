export type RuntimePhase = 'waiting' | 'detected' | 'connecting' | 'scanning' | 'ready' | 'disconnected' | 'unsupported' | 'error'
export type MenuAnchor = 'left' | 'center' | 'right' | 'above-handbrake'
export const DEFAULT_MENU_ANCHOR: MenuAnchor = 'above-handbrake'
export type RuntimeAction = 'tools' | 'cargo' | 'upright' | 'teleport'
export type RuntimeHotkeys = Record<RuntimeAction, number>

export interface TeleportTarget {
	level: string
	x: number
	y: number
	z: number
}

export interface VehiclePosition extends TeleportTarget {
	up: number
	hasTrailer: boolean
}

export interface RouteWaypoint {
	id: string
	number: number
	distance: number
}

export interface RouteDelivery {
	level: string
	points: Array<{ number: number; target: TeleportTarget }>
	unavailable?: boolean
}

export interface GameProcess {
	pid: number
	executablePath: string
	version: string
	windowReady: boolean
}

export interface RuntimeStatus {
	phase: RuntimePhase
	game: GameProcess | null
	menuEnabled: boolean
	cargoShortcut: boolean
	menuAnchor: MenuAnchor
	menuAnchorAvailable: boolean
	vehicleActionsAvailable: boolean
	hotkeys: RuntimeHotkeys
	hotkeysAvailable: boolean
	inGameTeleportAvailable: boolean
	autoConnect: boolean
	helperAvailable: boolean
	message: string
	diagnostics: string
}

export interface CargoStatus {
	phase: 'available' | 'installed' | 'unavailable'
	message: string
	backup?: string
}

export interface RuntimeReply {
	status: number
	state: number
	flags: number
	hotkey: number
	lastCommand: number
	frames: string
	report: string
}

export interface IPublicRuntime {
	getStatus(): Promise<RuntimeStatus>
	connect(): Promise<RuntimeStatus>
	disconnect(): Promise<RuntimeStatus>
	setMenu(enabled: boolean): Promise<RuntimeStatus>
	setMenuAnchor(anchor: MenuAnchor): Promise<RuntimeStatus>
	setHotkeys(hotkeys: RuntimeHotkeys): Promise<RuntimeStatus>
	setAutoConnect(enabled: boolean): Promise<RuntimeStatus>
	detectInstallation(): Promise<string | null>
	getCargoStatus(): Promise<CargoStatus>
	prepareCargo(): Promise<CargoStatus>
	openCargo(): Promise<RuntimeStatus>
	upright(): Promise<string>
	getWaypoints(): Promise<RouteWaypoint[]>
	teleportToWaypoint(id: string): Promise<string>
}

export interface IMainRuntime extends IPublicRuntime {
	start(): void
	stop(): Promise<void>
	assertGameClosed(): Promise<void>
}
