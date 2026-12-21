import { access, readFile } from 'node:fs/promises'
import { win32 } from 'node:path'

/** Steam escapes backslashes in its VDF; libraries need not be on C:. */
export function steamLibraries(vdf: string): string[] {
	return [...vdf.matchAll(/"path"\s+"((?:\\.|[^"\\])*)"/g)]
		.map(match => match[1].replaceAll('\\\\', '\\').replaceAll('\\"', '"'))
}

export function initialFromExecutable(executablePath: string): string | null {
	const normalized = win32.normalize(executablePath)
	if (!/\\Sources\\Bin\\SnowRunner\.exe$/i.test(normalized)) return null
	return win32.join(win32.dirname(win32.dirname(win32.dirname(normalized))), 'preload', 'paks', 'client', 'initial.pak')
}

export async function firstExisting(paths: string[]): Promise<string | null> {
	for (const candidate of new Set(paths)) {
		try { await access(candidate); return candidate } catch { /* Try the next library. */ }
	}
	return null
}

export async function initialInSteam(steamRoot: string): Promise<string | null> {
	let libraries: string[] = []
	try { libraries = steamLibraries(await readFile(win32.join(steamRoot, 'steamapps', 'libraryfolders.vdf'), 'utf8')) } catch { /* Older clients use only the default library. */ }
	return firstExisting([steamRoot, ...libraries].map(root => win32.join(root, 'steamapps', 'common', 'SnowRunner', 'preload', 'paks', 'client', 'initial.pak')))
}
