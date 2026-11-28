import { createHash } from 'node:crypto'
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { isTeleportTarget, LEVEL_ID } from './pipe'
import type { RouteWaypoint, TeleportTarget } from './types'

const SAVE_NAMES = ['CompleteSave', 'CompleteSave1', 'CompleteSave2', 'CompleteSave3']
const MAX_SAVE_BYTES = 16 * 1024 * 1024
// Steam campaign saves store route points in map units of 150 metres.
const METRES_PER_MAP_UNIT = 150

interface SavedRoute {
	identity: string
	timestamp: bigint
	level: string
	points: unknown[]
}

interface SavedWaypoint extends RouteWaypoint {
	target: TeleportTarget
}

function record(value: unknown): Record<string, unknown> | undefined {
	return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

async function readSave(directory: string, name: string): Promise<SavedRoute | null> {
	const file = await open(join(directory, name + '.cfg'), 'r').catch(error => {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
		throw error
	})
	if (!file) return null
	try {
		const { size } = await file.stat()
		if (size <= 0 || size > MAX_SAVE_BYTES) throw new Error('SnowRunner no terminó de guardar la partida o el archivo supera el tamaño admitido.')
		const data = Buffer.alloc(size)
		const { bytesRead } = await file.read(data)
		if (bytesRead !== size) throw new Error('SnowRunner está guardando la partida. Vuelve a leer la ruta en unos segundos.')
		let root: unknown
		try { root = JSON.parse(data.toString('utf8').replace(/\0+$/, '')) } catch {
			throw new Error('La partida guardada todavía no se puede leer. Espera al autoguardado de SnowRunner.')
		}
		const save = record(record(record(root)?.[name])?.SslValue)
		const level = save?.lastLoadedLevel
		const time = record(save?.saveTime)?.timestamp
		if (typeof level !== 'string' || !LEVEL_ID.test(level) || typeof time !== 'string' || !/^0x[0-9a-f]{1,16}$/i.test(time)) return null
		const points = record(save?.waypoints)?.[level]
		return { identity: name + '/' + String(save?.saveId ?? ''), timestamp: BigInt(time), level, points: Array.isArray(points) ? points : [] }
	} finally {
		await file.close()
	}
}

export async function readWaypoints(directory: string, position: TeleportTarget): Promise<SavedWaypoint[]> {
	const saves = (await Promise.all(SAVE_NAMES.map(name => readSave(directory, name)))).filter(save => save !== null)
	saves.sort((a, b) => a.timestamp > b.timestamp ? -1 : a.timestamp < b.timestamp ? 1 : 0)
	const save = saves[0]
	if (!save) throw new Error('No encontré una campaña guardada de SnowRunner en tu cuenta activa de Steam.')
	if (save.level !== position.level || saves[1]?.timestamp === save.timestamp) {
		throw new Error('Espera a que SnowRunner guarde tu campaña en este mapa y vuelve a leer la ruta.')
	}
	return save.points.flatMap((marker, index) => {
		const point = record(record(marker)?.point)
		if (typeof point?.x !== 'number' || typeof point.y !== 'number' || typeof point.z !== 'number') return []
		const target = {
			level: save.level, x: point.x * METRES_PER_MAP_UNIT,
			y: point.y * METRES_PER_MAP_UNIT, z: point.z * METRES_PER_MAP_UNIT
		}
		if (!isTeleportTarget(target)) return []
		const number = index + 1
		const id = createHash('sha256')
			.update(JSON.stringify([save.identity, number, target]))
			.digest('hex')
			.slice(0, 24)
		const distance = Math.round(Math.hypot(target.x - position.x, target.z - position.z))
		return [{ id, number, distance, target }]
	})
}
