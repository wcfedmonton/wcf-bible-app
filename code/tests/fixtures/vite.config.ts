import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import appConfig from '../../vite.config';
import { installApiBibleFixture } from './api-bible';
import { createGatewayFixture } from './gateway';
import { installYouVersionFixture } from './youversion';
import { installOpenBibleFixture } from './open-bible';
import { installTopicSearchFixture } from './topic-search';

export default defineConfig(
	mergeConfig(appConfig, {
		optimizeDeps: {
			include: ['@hocuspocus/provider', 'fractional-indexing', 'yjs', 'zod']
		},
		resolve: {
			alias:
				process.env.COLLABORATION_LOCAL_SECRET === 'local-browser-fixture'
					? { 'aws-jwt-verify': fileURLToPath(new URL('./collaboration-auth.ts', import.meta.url)) }
					: {}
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
					const youVersion = installYouVersionFixture();
					const restoreApiBible = installApiBibleFixture(youVersion.getMode);
					const restoreOpenBible = installOpenBibleFixture(youVersion.getMode);
					const restoreTopicSearch = installTopicSearchFixture();
					server.middlewares.use(
						(request: IncomingMessage, _response: ServerResponse, next: () => void) => {
							youVersion.withRequest(request.headers.cookie, next);
						}
					);
					server.httpServer?.once('close', () => {
						restoreTopicSearch();
						restoreOpenBible();
						restoreApiBible();
						youVersion.restore();
					});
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
