import type { UserConfig } from 'vite'
import { defineConfig, mergeConfig } from 'vite'
import { viteStaticCopy } from './static-assets.js'
import { paths } from './paths.js'
import { external, externalizePlugin, getBuildConfig, getBuildDefine, pluginHotRestart } from './vite.base.config.js'

export default defineConfig(forgeEnv => {
	const { forgeConfigSelf } = forgeEnv
	const define = getBuildDefine(forgeEnv)
	const rootDir = '../'

	const forgeConfig = forgeConfigSelf as any

	const config: UserConfig = {
		build: {
			lib: {
				entry: forgeConfig['entry'],
				fileName: () => '[name].cjs',
				formats: ['cjs']
			},
			rollupOptions: {
				output: {
					keepNames: true,
					manualChunks: undefined,
					chunkFileNames: '[name]-[hash].cjs'
				},
				external: [...external, '**/renderer']
			}
		},
		plugins: [
			externalizePlugin({ filter: /\/renderer(\.ts)?$/ }),
			pluginHotRestart('restart'),
			viteStaticCopy({
				targets: [
					{ src: paths.favicon, dest: rootDir, rename: { stripBase: true } },
					{ src: paths.readme, dest: rootDir },
					{ src: paths.license, dest: rootDir },
					{ src: paths.privacy, dest: rootDir },
					{ src: paths.notice, dest: rootDir },
					{ src: paths.thirdPartyNotices, dest: rootDir }
				]
			})
		],
		esbuild: {
			supported: { 'top-level-await': true },
			target: 'node25'
		},
		define,
		resolve: {
			mainFields: ['module', 'jsnext:main', 'jsnext']
		}
	}

	return mergeConfig(getBuildConfig(forgeEnv), config)
})
