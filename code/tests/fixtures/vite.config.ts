import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import appConfig from '../../vite.config';

export default defineConfig(
	mergeConfig(appConfig, {
		resolve: {
			alias: {
				'@youversion/platform-core': fileURLToPath(new URL('./youversion.ts', import.meta.url))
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
					server.middlewares.use((request, response, next) => {
						if (
							request.method === 'GET' &&
							request.url === '/__test/gateway/users/test-user/sets'
						) {
							response.setHeader('Content-Type', 'application/json');
							response.end(
								JSON.stringify([
									{ id: 'test-set', name: 'Fixture set', lastEdited: 'Dec 10, 2026', verses: [] }
								])
							);
							return;
						}

						next();
					});
				}
			}
		]
	})
);
