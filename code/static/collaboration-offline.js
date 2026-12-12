const cacheName = 'wcf-local-verse-shell-v1';
const shellPath = '/verse-sets?offline-shell=1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
	const { request } = event;
	const url = new URL(request.url);
	if (request.method !== 'GET' || url.origin !== self.location.origin) return;
	if (request.mode === 'navigate' && url.pathname === '/verse-sets') {
		event.respondWith(fetch(request).catch(async () => (await (await caches.open(cacheName)).match(shellPath)) || Response.error()));
	} else if (/\.(?:svelte|[cm]?[jt]s|css|json|png|svg|webp|woff2?)(?:$|\/)/.test(url.pathname) || url.pathname.startsWith('/@')) {
		event.respondWith(fetch(request).catch(async () => (await (await caches.open(cacheName)).match(request, { ignoreVary: true })) || Response.error()));
	}
});
