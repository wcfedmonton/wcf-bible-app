import { setTimeout as delay } from 'node:timers/promises';
import { AsyncLocalStorage } from 'node:async_hooks';

export function installYouVersionFixture() {
	const originalFetch = globalThis.fetch;
	const requestMode = new AsyncLocalStorage<string | undefined>();
	globalThis.fetch = async (input, init) => {
		const url = URL.parse(input instanceof Request ? input.url : String(input));
		if (url?.origin !== 'https://api.youversion.com') return originalFetch(input, init);

		const id = url.pathname.split('/').at(-1)!;
		const mode = requestMode.getStore();
		if (mode === 'rate-limited') {
			return new Response('Rate limited', { status: 429, headers: { 'Retry-After': '300' } });
		}
		if (mode === 'unavailable' || (mode === 'missing-one' && id.endsWith('.2'))) {
			return Response.json(
				{ message: 'Fixture passage is unavailable' },
				{ status: mode === 'unavailable' ? 503 : 404 }
			);
		}
		if (mode === 'slow-one' && id.endsWith('.2')) {
			await delay(6_500, undefined, { signal: init?.signal ?? undefined });
		}
		return Response.json(
			{ id, content: `Initial fixture verse ${id}` },
			{ headers: { 'Cache-Control': mode === 'cacheable' ? 'public, max-age=120' : 'no-store' } }
		);
	};
	return {
		getMode: () => requestMode.getStore(),
		withRequest(cookie: string | undefined, next: () => void) {
			requestMode.run(/(?:^|;\s*)fixture-bible=([^;]+)/.exec(cookie ?? '')?.[1], next);
		},
		restore() {
			globalThis.fetch = originalFetch;
		}
	};
}
