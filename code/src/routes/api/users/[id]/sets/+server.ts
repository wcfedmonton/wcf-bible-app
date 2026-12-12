import { GATEWAY_ENDPOINT } from '$env/static/private';
import { error, json } from '@sveltejs/kit';
import { errorDetails, logEvent, observe } from '$lib/server/observability';
import type { RequestHandler } from './$types';
import { collaborationMode, localCollaboration } from '$lib/server/localCollaboration';

export const GET: RequestHandler = async ({ params, cookies, url }) => {
	const token = cookies.get('idToken');
	if (!token) error(401, 'Sign in to load verse sets.');

	try {
		const response = await observe('Verse sets gateway GET /users/[id]/sets', () =>
			fetch(`${GATEWAY_ENDPOINT}/users/${encodeURIComponent(params.id)}/sets`, {
				headers: { Authorization: token }
			})
		);
		if (response.ok) {
			const sets: unknown = await response.json();
			if (Array.isArray(sets)) {
				if (collaborationMode(url) !== 'local') return json(sets);
				const local = await localCollaboration({ url, cookies });
				if (!local || local.owner !== params.id) return json(sets);
				const snapshots = await local
					.published()
					.then((result) => (result.ok ? result.json() : []))
					.catch(() => []);
				return json([...sets, ...snapshots], { headers: { 'Cache-Control': 'no-store' } });
			}
			logEvent('warn', 'verse_sets.gateway.invalid_response', { status: response.status });
		}
	} catch (cause) {
		logEvent('warn', 'verse_sets.gateway.read_failed', errorDetails(cause));
	}
	error(502, 'Verse sets are temporarily unavailable.');
};
