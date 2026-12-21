import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = dirname(dirname(fileURLToPath(import.meta.url)))
const upstream = 'https://github.com/hrobarikt/snowrunner-toolsmenu.git'
const commit = 'cbf396cb3f1f0f77ac7e3c72815cf90c7ff8a435'
const destination = join(repo, '.runtime-tools')
const manifestPath = join(destination, 'manifest.json')
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex')
const patch = join(repo, 'native', 'srtm-cargo.patch')
const patchHash = hash(patch)
const recipeHash = hash(fileURLToPath(import.meta.url))
const run = (exe, args, options = {}) => execFileSync(exe, args, { windowsHide: true, stdio: 'inherit', ...options })

function verify() {
	try {
		const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
		return manifest.commit === commit && manifest.patchSHA256 === patchHash && manifest.recipeSHA256 === recipeHash && ['srtm.dll', 'srtm-inject.exe', 'LICENSE.txt', 'source.zip'].every(file => manifest.sha256[file] && hash(join(destination, file)) === manifest.sha256[file])
	} catch { return false }
}

if (process.argv.includes('--check')) {
	if (!verify()) throw new Error('Falta preparar o verificar el componente nativo: npm run runtime:prepare')
	console.log('Componente nativo y fuentes verificados.')
} else if (verify()) {
	console.log('Componente nativo ya preparado y verificado.')
} else {
	if (process.platform !== 'win32') throw new Error('El componente nativo se compila en Windows con Visual Studio C++ y CMake.')
	const source = process.env.SNOWRUNNER_RUNTIME_SOURCE ? resolve(process.env.SNOWRUNNER_RUNTIME_SOURCE) : join(repo, '.local', 'toolsmenu-source')
	if (!existsSync(source)) {
		mkdirSync(dirname(source), { recursive: true })
		run('git', ['clone', '--no-checkout', upstream, source])
		run('git', ['-C', source, 'checkout', '--detach', commit])
	}
	const actualCommit = execFileSync('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true }).trim()
	if (actualCommit !== commit) throw new Error(`El componente nativo debe usar el commit ${commit}. No se modificará el checkout existente.`)
	const staging = join(repo, '.local')
	mkdirSync(staging, { recursive: true })
	const patched = mkdtempSync(join(staging, 'runtime-build-'))
	run('git', ['clone', '--quiet', '--no-checkout', '--no-hardlinks', source, patched])
	run('git', ['-C', patched, 'checkout', '--detach', commit])
	run('git', ['-C', patched, 'apply', '--check', patch])
	run('git', ['-C', patched, 'apply', '--index', patch])
	const tree = execFileSync('git', ['-C', patched, 'write-tree'], { encoding: 'utf8', windowsHide: true }).trim()
	const vswhere = join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe')
	const installation = execFileSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8', windowsHide: true }).trim()
	if (!installation) throw new Error('Instala Visual Studio Build Tools con C++ y CMake para compilar el componente.')
	const cmake = join(installation, 'Common7', 'IDE', 'CommonExtensions', 'Microsoft', 'CMake', 'CMake', 'bin', 'cmake.exe')
	// MSBuild rejects duplicate Path/PATH entries inherited from managed shells.
	const environment = { ...process.env }
	const pathKey = Object.keys(environment).find(key => key.toLowerCase() === 'path')
	const searchPath = pathKey ? environment[pathKey] : ''
	for (const key of Object.keys(environment)) if (key.toLowerCase() === 'path') delete environment[key]
	environment.Path = searchPath
	const build = join(patched, 'build')
	run(cmake, ['-S', patched, '-B', build, '-A', 'x64'], { env: environment })
	run(cmake, ['--build', build, '--config', 'Release', '--target', 'srtm-inject'], { env: environment })
	mkdirSync(destination, { recursive: true })
	for (const file of ['srtm.dll', 'srtm-inject.exe']) copyFileSync(join(build, 'src', 'dll', 'Release', file), join(destination, file))
	copyFileSync(join(patched, 'LICENSE'), join(destination, 'LICENSE.txt'))
	run('git', ['-C', patched, 'archive', '--format=zip', `--output=${join(destination, 'source.zip')}`, tree])
	writeFileSync(join(destination, 'README.txt'), `SnowRunner Tools Menu — componente independiente GPL-3.0\nFuente: ${upstream}\nCommit base: ${commit}\nStudio añade Cargas, posición del menú, atajos configurables y un selector de TP en la campaña individual.\nSHA-256 del parche: ${patchHash}\nEl código fuente completo del componente compilado se incluye en source.zip.\nStudio ejecuta el componente de forma independiente.\n`)
	writeFileSync(manifestPath, JSON.stringify({ repository: upstream, commit, patchSHA256: patchHash, recipeSHA256: recipeHash, license: 'GPL-3.0', sha256: Object.fromEntries(['srtm.dll', 'srtm-inject.exe', 'LICENSE.txt', 'source.zip'].map(file => [file, hash(join(destination, file))])) }, null, 2) + '\n')
	if (!verify()) throw new Error('No se pudo verificar el componente recién compilado.')
	console.log('Componente nativo, licencia y fuentes preparados.')
}
