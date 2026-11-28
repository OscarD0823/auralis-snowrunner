import { readFileSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const _dirname = dirname(fileURLToPath(import.meta.url))
const version = JSON.parse(String(readFileSync(join(_dirname, '../../package.json')))).version

/** Конфигурация Electron Forge. */
class ForgeConfig {
	/** Конфигурация `main` процесса. */
	mainConfigPath = this.getPathToConfig('main')

	/** Конфигурация для `preload` процесса. */
	preloadConfigPath = this.getPathToConfig('preload')

	/** Конфигурация для `renderer` процесса. */
	rendererConfigPath = this.getPathToConfig('renderer')

	/** Получить объект конфигурации. */
	/**
	 * @returns {import("@electron-forge/shared-types").ForgeConfig}
	 */
	getConfig() {
		return {
			outDir: process.env.SNOWRUNNER_BUILD_OUT || 'out',
			packagerConfig: {
				extraResource: [join(_dirname, '../../.runtime-tools')],
				overwrite: true,
				executableName: 'Auralis SnowRunner Studio',
				icon: '.vite/favicon.ico',
				appBundleId: 'com.oscard0823.snowrunnerstudio',
				// Only compiled application assets belong in the distribution.
				// Test screenshots, diagnostics and extracted game assets also live
				// under .vite, and must never be shipped with the editor.
				ignore: file => {
					const path = file.replaceAll('\\', '/')
					if (!path || path === '/package.json' || path === '/.vite') return false
					return !/^\/\.vite\/(?:build(?:\/|$)|renderer(?:\/|$)|(?:favicon\.ico|README\.md|LICENSE|NOTICE\.md|PRIVACY\.md|THIRD_PARTY_NOTICES\.md)$)/.test(path)
				}
			},
			makers: [
				{
					name: '@electron-forge/maker-squirrel',
					config: {
						name: 'SnowRunnerStudio',
						authors: 'OscarD0823',
						description: 'Editor visual multilingüe para SnowRunner',
						exe: 'Auralis SnowRunner Studio.exe',
						setupExe: 'Auralis SnowRunner Studio Setup.exe',
						setupIcon: join(_dirname, '../images/favicon.ico'),
						iconUrl: 'https://raw.githubusercontent.com/OscarD0823/auralis-snowrunner/main/src/images/favicon.ico',
						shortcutName: 'Auralis SnowRunner Studio',
						noMsi: true
					}
				}
			],
			publishers: [
				{
					name: '@electron-forge/publisher-github',
					config: {
						repository: {
							owner: 'OscarD0823',
							name: 'snowrunner'
						},
						draft: false,
						prerelease: false
					}
				}
			],
			hooks: {
				async prePackage() {
					execFileSync(process.execPath, [join(_dirname, '../../scripts/prepare-runtime.mjs')], { stdio: 'inherit', windowsHide: true })
					console.info('Change version')
					await rm(join(_dirname, '../../.vite/renderer/src/renderer/pages/images'), { recursive: true, force: true })

					const path = join(_dirname, '../modules/app/constants.ts')
					const constsData = String(await readFile(path))

					const versionPattern = /(readonly VERSION = )(['"]).*?\2/
					if (!versionPattern.test(constsData)) {
						throw new Error('No se pudo sincronizar VERSION con package.json.')
					}
					const updatedConsts = constsData.replace(versionPattern, `$1'${version}'`)

					await writeFile(path, updatedConsts)
				}
			},
			plugins: [
				{
					name: '@electron-forge/plugin-vite',
					config: {
						build: [
							{
								entry: join(_dirname, '../main/index.ts'),
								config: this.mainConfigPath
							},
							{
								entry: join(_dirname, '../renderer/preload.ts'),
								target: 'preload',
								config: this.preloadConfigPath
							}
						],
						renderer: [
							{
								name: 'renderer',
								config: this.rendererConfigPath
							}
						]
					}
				}
			]
		}
	}

	/**
	 * @param {string} name Название файла конфигурации.
	 * @returns {string} Путь до файла конфигурации.
	 */
	getPathToConfig(name) {
		return `src/build-configs/vite.${name}.config.ts`
	}
}

export default new ForgeConfig().getConfig()
