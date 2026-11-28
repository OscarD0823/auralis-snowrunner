import { createConnection } from 'node:net'
import { readHotkeys, RUNTIME_ACTIONS } from './hotkeys'
import type { RouteDelivery, RuntimeHotkeys, RuntimeReply, TeleportTarget, VehiclePosition } from './types'

// Public IPC of the independent GPL helper; no native code is linked into Studio.
const MAGIC = 0x4D545253
const VERSION = 2
const HEADER_BYTES = 40
const MAX_REPORT_BYTES = 64 * 1024
const MAX_ROUTE_POINTS = 4096
export const LEVEL_ID = /^level_(us|ru)_[a-z0-9_]{1,22}$/
export type RuntimePayload = TeleportTarget | RuntimeHotkeys | RouteDelivery

export function isTeleportTarget(point: TeleportTarget): boolean {
	return LEVEL_ID.test(point.level) && [point.x, point.y, point.z].every(Number.isFinite)
		&& Math.abs(point.x) <= 3000 && Math.abs(point.z) <= 3000 && point.y >= -150 && point.y <= 1500
}

export function parsePosition(report: string): VehiclePosition {
	const [format, level, x, y, z, up, trailer, ...extra] = report.split(' ')
	const position = { level, x: Number(x), y: Number(y), z: Number(z), up: Number(up), hasTrailer: trailer === '1' }
	if (format !== 'nav1' || extra.length || !x || !y || !z || !up || !LEVEL_ID.test(level)
		|| ![position.x, position.y, position.z, position.up].every(Number.isFinite) || Math.abs(position.up) > 1.01
		|| (trailer !== '0' && trailer !== '1')) {
		throw new Error('SnowRunner no devolvió una posición válida.')
	}
	return position
}

export function parseRouteRequest(report: string): { ticket: number; position: VehiclePosition } | null {
	if (!report) return null
	const fields = /^pick1 ([1-9][0-9]{0,9}) (.+)$/.exec(report)
	const ticket = Number(fields?.[1])
	if (!fields || ticket > 0xffffffff) throw new Error('La solicitud de ruta del juego es inválida.')
	return { ticket, position: parsePosition(`nav1 ${fields[2]}`) }
}

export function parseRuntimeReply(bytes: Buffer): RuntimeReply | null {
	if (bytes.length < HEADER_BYTES) return null
	if (bytes.readUInt32LE(0) !== MAGIC || bytes.readUInt32LE(4) !== VERSION) {
		throw new Error('El componente de conexión usa otra versión. Reinicia SnowRunner después de actualizar Studio.')
	}
	const reportLength = bytes.readUInt32LE(28)
	if (reportLength > MAX_REPORT_BYTES || bytes.length > HEADER_BYTES + MAX_REPORT_BYTES) {
		throw new Error('Respuesta de conexión demasiado grande.')
	}
	if (bytes.length < HEADER_BYTES + reportLength) return null
	if (bytes.length !== HEADER_BYTES + reportLength) throw new Error('Respuesta de conexión inválida.')
	return {
		status: bytes.readUInt32LE(8), state: bytes.readUInt32LE(12),
		flags: bytes.readUInt32LE(16), hotkey: bytes.readUInt32LE(20),
		lastCommand: bytes.readUInt32LE(24), frames: bytes.readBigUInt64LE(32).toString(),
		report: bytes.subarray(HEADER_BYTES).toString('utf8')
	}
}

function encodePayload(opcode: number, payload?: RuntimePayload): Buffer {
	if (opcode === 9) {
		if (!payload || !('x' in payload) || !isTeleportTarget(payload)) throw new Error('El punto de destino no es válido.')
		const binary = Buffer.alloc(44)
		binary.write(payload.level, 0, 31, 'ascii')
		binary.writeFloatLE(payload.x, 32)
		binary.writeFloatLE(payload.y, 36)
		binary.writeFloatLE(payload.z, 40)
		return binary
	}
	if (opcode === 10) {
		const hotkeys = readHotkeys(payload)
		if (!hotkeys) throw new Error('Los atajos de SnowRunner no son válidos.')
		const binary = Buffer.alloc(16)
		RUNTIME_ACTIONS.forEach((action, index) => binary.writeUInt32LE(hotkeys[action], index * 4))
		return binary
	}
	if (opcode === 12) {
		if (!payload || !('points' in payload) || !LEVEL_ID.test(payload.level) || payload.points.length > MAX_ROUTE_POINTS ||
			(payload.unavailable && payload.points.length)) throw new Error('La ruta de SnowRunner no es válida.')
		const binary = Buffer.alloc(40 + payload.points.length * 16)
		binary.write(payload.level, 0, 31, 'ascii')
		binary.writeUInt32LE(payload.points.length, 32)
		binary.writeUInt32LE(payload.unavailable ? 1 : 0, 36)
		for (const [index, { number, target }] of payload.points.entries()) {
			if (!Number.isInteger(number) || number < 1 || number > 0xffffffff ||
				target.level !== payload.level || !isTeleportTarget(target)) throw new Error('La ruta contiene un punto inválido.')
			const offset = 40 + index * 16
			binary.writeUInt32LE(number, offset)
			binary.writeFloatLE(target.x, offset + 4)
			binary.writeFloatLE(target.y, offset + 8)
			binary.writeFloatLE(target.z, offset + 12)
		}
		return binary
	}
	return Buffer.alloc(0)
}

export async function runtimeCommand(pid: number, opcode: number, argument = 0, payload?: RuntimePayload): Promise<RuntimeReply> {
	if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error('Proceso de SnowRunner inválido.')
	const data = encodePayload(opcode, payload)
	const request = Buffer.alloc(16 + data.length)
	request.writeUInt32LE(MAGIC, 0)
	request.writeUInt32LE(VERSION, 4)
	request.writeUInt32LE(opcode, 8)
	request.writeUInt32LE(argument, 12)
	data.copy(request, 16)
	return new Promise((resolve, reject) => {
		const socket = createConnection(`\\\\.\\pipe\\srtm-${pid}`)
		let received = Buffer.alloc(0)
		let settled = false
		const finish = (error?: Error, reply?: RuntimeReply) => {
			if (settled) return
			settled = true
			socket.destroy()
			if (error) reject(error)
			else resolve(reply!)
		}
		socket.setTimeout(5000, () => finish(new Error('SnowRunner no respondió a tiempo.')))
		socket.once('error', error => finish(error))
		socket.once('end', () => finish(new Error('La conexión terminó antes de recibir la respuesta.')))
		socket.once('connect', () => socket.write(request))
		socket.on('data', chunk => {
			try {
				const data = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
				if (received.length + data.length > HEADER_BYTES + MAX_REPORT_BYTES) throw new Error('Respuesta de conexión demasiado grande.')
				received = Buffer.concat([received, data])
				const reply = parseRuntimeReply(received)
				if (reply) finish(undefined, reply)
			} catch (error) { finish(error as Error) }
		})
	})
}
