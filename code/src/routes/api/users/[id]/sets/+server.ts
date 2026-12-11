import { GATEWAY_ENDPOINT } from '$env/static/private';
import { error, json } from '@sveltejs/kit';
import { errorDetails, logEvent, observe } from '$lib/server/observability';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, cookies }) => {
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
			if (Array.isArray(sets)) return json(sets);
			logEvent('warn', 'verse_sets.gateway.invalid_response', { status: response.status });
		}
	} catch (cause) {
		logEvent('warn', 'verse_sets.gateway.read_failed', errorDetails(cause));
	}
	error(502, 'Verse sets are temporarily unavailable.');
};
