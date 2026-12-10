import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import appConfig from '../../vite.config';
import { installApiBibleFixture } from './api-bible';
import { createGatewayFixture } from './gateway';

export default defineConfig(
	mergeConfig(appConfig, {
		resolve: {
			alias: {
				'@youversion/platform-core': fileURLToPath(new URL('./youversion.ts', import.meta.url)),
				biblesdk: fileURLToPath(new URL('./biblesdk.ts', import.meta.url))
			}
		},
		plugins: [
			{
				name: 'browser-test-fixtures',
				enforce: 'pre',
				transform(source, id, options) {
					if (!options?.ssr && id.replaceAll('\\', '/').endsWith('/src/routes/+layout.svelte')) {
						return source.replace(
							'<script lang="ts">',
							`<script lang="ts">
								import { onMount } from 'svelte';
								onMount(() => { document.documentElement.dataset.testHydrated = 'true'; });`
						);
					}
				},
				configureServer(server) {
					const restoreFetch = installApiBibleFixture();
					server.httpServer?.once('close', restoreFetch);
					const gateway = createGatewayFixture();
					server.middlewares.use((request, response, next) => {
						if (request.url?.startsWith('/__test/gateway/')) {
							void gateway(request, response).catch(next);
							return;
						}

						next();
					});
				}
			}
		]
	})
);
