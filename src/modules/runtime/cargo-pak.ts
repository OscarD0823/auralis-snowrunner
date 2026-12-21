import { createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { crc32, deflateRaw, inflateRaw } from 'node:zlib'

export const cargoGameBuild = '1.907887.SNOW_DLC_19'
export const cargoExecutableHash = 'd46623b23808d19a40f7ebeec15332d11f97317637ec4d4e072a501bc78a77c8'

const moduleName = 'game.truck_manager.current_truck_placement_listener'
const debug = { variant: 'debug', source: '2b9f7abd90bb1ded844bf640002c926d40c2899562ad77ef24269d5ce6a2bc43' }
const variants = [
	{ variant: 'profile', source: 'ff287127d3fb28ddec018833c2123dd2316638a6bd4ed96af606b8b596f1f69a', installed: '32a95ad2317670e134aa33051487624510c5c2dc101e53046f83a58404b7575b' },
	{ variant: 'release', source: '22ce203da583faba881e148bec83af1a2e87d37c47328c6fb59e829937df8ad8', installed: 'fffa188232bc9fb8462c1654ee4a2afdb2472a8cd443345e4eb64b24a95442c7' }
]
const bundlePath = (variant: string) => `[ssl_cache]/initial_${variant}.sslbundle`
const maxBundleSize = 16 * 1024 * 1024
const endMarker = Buffer.from([0x50, 0x4b, 0x05, 0x06])
const inflate = promisify(inflateRaw)
const deflate = promisify(deflateRaw)

export const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')

class CargoArchiveError extends Error {
	constructor() { super('El archivo del juego no coincide con los scripts de carga compatibles de Steam.'); this.name = 'CargoArchiveError' }
}

function findDirectory(bytes: Buffer) {
	const end = bytes.lastIndexOf(endMarker)
	if (end < 0 || end + 22 > bytes.length || bytes.length - end > 65557) throw new CargoArchiveError()
	const start = bytes.readUInt32LE(end + 16)
	if (start > end || bytes.readUInt32LE(end + 12) !== end - start || bytes.readUInt32LE(end + 4) !== 0) throw new CargoArchiveError()
	const records: Buffer[] = []
	const bundles = new Map<string, number>()
	for (let cursor = start; cursor < end;) {
		if (cursor + 46 > end || bytes.readUInt32LE(cursor) !== 0x02014b50) throw new CargoArchiveError()
		const nameLength = bytes.readUInt16LE(cursor + 28)
		const next = cursor + 46 + nameLength + bytes.readUInt16LE(cursor + 30) + bytes.readUInt16LE(cursor + 32)
		if (next > end) throw new CargoArchiveError()
		const name = bytes.toString('utf8', cursor + 46, cursor + 46 + nameLength).replaceAll('\\', '/')
		if (name === bundlePath(debug.variant) || variants.some(({ variant }) => name === bundlePath(variant))) {
			if (bundles.has(name)) throw new CargoArchiveError()
			bundles.set(name, records.length)
		}
		records.push(bytes.subarray(cursor, next))
		cursor = next
	}
	if (records.length !== bytes.readUInt16LE(end + 10) || bundles.size !== 3) throw new CargoArchiveError()
	return { start, end, records, bundles }
}

async function readBundle(bytes: Buffer, record: Buffer, directoryOffset: number) {
	const offset = record.readUInt32LE(42)
	const compressed = record.readUInt32LE(20)
	const size = record.readUInt32LE(24)
	const flags = record.readUInt16LE(8)
	const method = record.readUInt16LE(10)
	if (offset + 30 > directoryOffset || size > maxBundleSize || bytes.readUInt32LE(offset) !== 0x04034b50
		|| (flags & ~0x800) !== 0 || (method !== 0 && method !== 8) || bytes.readUInt16LE(offset + 6) !== flags
		|| bytes.readUInt16LE(offset + 8) !== method) throw new CargoArchiveError()
	const nameLength = bytes.readUInt16LE(offset + 26)
	const dataOffset = offset + 30 + nameLength + bytes.readUInt16LE(offset + 28)
	if (dataOffset + compressed > directoryOffset || !bytes.subarray(offset + 30, offset + 30 + nameLength).equals(record.subarray(46, 46 + record.readUInt16LE(28)))) throw new CargoArchiveError()
	const stored = bytes.subarray(dataOffset, dataOffset + compressed)
	const content = method === 0 ? stored : await inflate(stored, { maxOutputLength: maxBundleSize })
	if (content.length !== size || crc32(content) !== record.readUInt32LE(16)) throw new CargoArchiveError()
	return { content, header: bytes.subarray(offset, dataOffset) }
}

// S3DB stores module names, their sizes, then the compiled modules. The debug
// module comes from this same install. The executable installer ships no game data.
function findListener(bytes: Buffer) {
	if (bytes.length < 20 || bytes.toString('ascii', 0, 4) !== 'S3DB') throw new CargoArchiveError()
	const count = bytes.readUInt32LE(11)
	if (count === 0 || count > 10000) throw new CargoArchiveError()
	let position = 20
	let target = -1
	for (let index = 0; index < count; index++) {
		if (position + 4 > bytes.length) throw new CargoArchiveError()
		const length = bytes.readUInt32LE(position)
		position += 4
		if (length > bytes.length - position) throw new CargoArchiveError()
		if (bytes.toString('utf8', position, position + length) === moduleName) {
			if (target !== -1) throw new CargoArchiveError()
			target = index
		}
		position += length
	}
	const table = position + 1
	const firstModule = table + count * 4
	if (target < 0 || firstModule > bytes.length) throw new CargoArchiveError()
	let start = firstModule
	let moduleStart = 0
	let moduleEnd = 0
	for (let index = 0; index < count; index++) {
		const length = bytes.readUInt32LE(table + index * 4)
		if (length < 16 || length > bytes.length - start || bytes.toString('ascii', start, start + 4) !== 'SSLB' || bytes.readUInt32LE(start + 12) !== length - 16) throw new CargoArchiveError()
		if (index === target) { moduleStart = start; moduleEnd = start + length }
		start += length
	}
	if (start !== bytes.length) throw new CargoArchiveError()
	return { sizeField: table + target * 4, start: moduleStart, end: moduleEnd }
}

function replaceListener(bundle: Buffer, listener: Buffer) {
	const { sizeField, start, end } = findListener(bundle)
	const prefix = Buffer.from(bundle.subarray(0, start))
	prefix.writeUInt32LE(listener.length, sizeField)
	return Buffer.concat([prefix, listener, bundle.subarray(end)])
}

export async function planCargoPatch(bytes: Buffer, write = false): Promise<{ installed: boolean, output?: Buffer }> {
	const archive = findDirectory(bytes)
	const lookup = async(variant: string) => {
		const index = archive.bundles.get(bundlePath(variant))!
		return { index, ...await readBundle(bytes, archive.records[index], archive.start) }
	}
	const [debugEntry, ...entries] = await Promise.all([lookup(debug.variant), ...variants.map(({ variant }) => lookup(variant))])
	if (sha256(debugEntry.content) !== debug.source) throw new CargoArchiveError()
	const hashes = entries.map(({ content }) => sha256(content))
	if (hashes.every((hash, index) => hash === variants[index].installed)) return { installed: true }
	if (hashes.some((hash, index) => hash !== variants[index].source)) throw new CargoArchiveError()
	if (!write) return { installed: false }

	const location = findListener(debugEntry.content)
	const listener = debugEntry.content.subarray(location.start, location.end)
	const records = [...archive.records]
	const parts = [bytes.subarray(0, archive.start)]
	let offset = archive.start
	// Append the two changed entries and repoint their directory records. This
	// preserves both the bytes and offsets of the other game and mod assets.
	for (const [index, entry] of entries.entries()) {
		const content = replaceListener(entry.content, listener)
		if (sha256(content) !== variants[index].installed) throw new CargoArchiveError()
		const packed = await deflate(content, { level: 9 })
		const record = Buffer.from(records[entry.index])
		const header = Buffer.from(entry.header)
		const checksum = crc32(content)
		header.writeUInt16LE(8, 8)
		header.writeUInt32LE(checksum, 14)
		header.writeUInt32LE(packed.length, 18)
		header.writeUInt32LE(content.length, 22)
		record.writeUInt16LE(8, 10)
		record.writeUInt32LE(checksum, 16)
		record.writeUInt32LE(packed.length, 20)
		record.writeUInt32LE(content.length, 24)
		record.writeUInt32LE(offset, 42)
		parts.push(header, packed)
		offset += header.length + packed.length
		records[entry.index] = record
	}
	const directory = Buffer.concat(records)
	const end = Buffer.from(bytes.subarray(archive.end, archive.end + 22))
	end.writeUInt32LE(directory.length, 12)
	end.writeUInt32LE(offset, 16)
	end.writeUInt16LE(0, 20)
	const endOffset = offset + directory.length + end.length
	const output = Buffer.concat([...parts, directory, end, Buffer.alloc((2048 - endOffset % 2048) % 2048)])
	if (!(await planCargoPatch(output)).installed) throw new CargoArchiveError()
	return { installed: true, output }
}
