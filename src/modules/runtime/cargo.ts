import { constants } from 'node:fs'
import { copyFile, open, readFile, rename, rm, stat } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { dirname, resolve } from 'node:path'
import { cargoExecutableHash, cargoGameBuild, planCargoPatch, sha256 } from './cargo-pak'
import type { CargoStatus } from './types'

const maxArchiveSize = 512 * 1024 * 1024

async function fingerprint(path: string) {
	const [archive, executable] = await Promise.all([stat(path), stat(gameExecutable(path))])
	return `${path}:${archive.size}:${archive.mtimeMs}:${executable.size}:${executable.mtimeMs}`
}

const gameExecutable = (path: string) => resolve(dirname(path), '../../../Sources/Bin/SnowRunner.exe')

async function readCompatibleArchive(path: string) {
	const executable = await readFile(gameExecutable(path))
	if (sha256(executable) !== cargoExecutableHash) throw new Error(`La carga en campaña necesita la versión de Steam ${cargoGameBuild}.`)
	if ((await stat(path)).size > maxArchiveSize) throw new Error('El archivo del juego supera el tamaño admitido para preparar Cargas.')
	return readFile(path)
}

export class CargoInstaller {
	private cached?: { key: string, status: Promise<CargoStatus> }
	private installing?: Promise<CargoStatus>

	constructor(private readonly requireClosed: () => Promise<void>) {}

	async status(path?: string) {
		if (!path) return { phase: 'unavailable', message: 'Selecciona la instalación de SnowRunner para preparar Cargas.' } satisfies CargoStatus
		try {
			const key = await fingerprint(path)
			if (this.cached?.key !== key) this.cached = { key, status: this.readStatus(path) }
			return this.cached.status
		} catch {
			return { phase: 'unavailable', message: 'No se encontraron los archivos de SnowRunner.' } satisfies CargoStatus
		}
	}

	install(path?: string) {
		if (!path) throw new Error('Selecciona la instalación de SnowRunner primero.')
		this.installing ??= this.apply(path).finally(() => { this.installing = undefined; this.cached = undefined })
		return this.installing
	}

	private async readStatus(path: string): Promise<CargoStatus> {
		try {
			const { installed } = await planCargoPatch(await readCompatibleArchive(path))
			return installed
				? { phase: 'installed', message: 'Cargas está disponible en tu campaña individual.' }
				: { phase: 'available', message: 'Cierra SnowRunner para preparar Cargas una sola vez.' }
		} catch (error) {
			return { phase: 'unavailable', message: error instanceof Error ? error.message : String(error) }
		}
	}

	private async apply(path: string): Promise<CargoStatus> {
		await this.requireClosed()
		const original = await readCompatibleArchive(path)
		const { output } = await planCargoPatch(original, true)
		if (!output) return this.readStatus(path)
		const hash = sha256(original)
		const backup = `${path}.auralis-cargo-${hash.slice(0, 16)}.bak`
		const staged = `${path}.auralis-cargo-${randomUUID()}.tmp`
		await copyFile(path, backup, constants.COPYFILE_EXCL).catch(error => {
			if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
		})
		if (sha256(await readFile(backup)) !== hash) throw new Error('La copia de seguridad de Cargas no coincide. El archivo del juego no se modificó.')
		try {
			const file = await open(staged, 'wx')
			try { await file.writeFile(output); await file.sync() } finally { await file.close() }
			if (sha256(await readFile(path)) !== hash) throw new Error('El archivo del juego cambió mientras se preparaba Cargas. Vuelve a intentarlo.')
			await this.requireClosed()
			await rename(staged, path)
		} finally {
			await rm(staged, { force: true })
		}
		return { phase: 'installed', message: 'Cargas está preparado. Abre SnowRunner y carga tu partida.', backup }
	}
}
