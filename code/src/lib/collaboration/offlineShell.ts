const shellPath = '/verse-sets?offline-shell=1';
const cacheName = 'wcf-local-verse-shell-v1';

export async function removeOfflineShell() {
	if (!('caches' in window)) return;
	await (await caches.open(cacheName)).delete(shellPath);
}

export async function prepareOfflineShell() {
	if (!('serviceWorker' in navigator) || !('caches' in window)) return;
	await navigator.serviceWorker.register('/collaboration-offline.js', {
		scope: '/verse-sets'
	});
	const cache = await caches.open(cacheName);
	const urls = performance
		.getEntriesByType('resource')
		.map((entry) => new URL(entry.name))
		.filter(
			(url) =>
				url.origin === location.origin &&
				(/\.(?:svelte|[cm]?[jt]s|css|json|png|svg|webp|woff2?)(?:$|\/)/.test(url.pathname) ||
					url.pathname.startsWith('/@'))
		);
	const shell = await fetch(shellPath, { cache: 'no-store' });
	if (!shell.ok || shell.redirected) return;
	await cache.addAll([...new Set(urls.map((url) => url.href))]);
	await cache.put(shellPath, shell);
	await navigator.serviceWorker.ready;
}
