import type { RequestHandler } from './$types';
import { proxySetRequest } from '$lib/server/setGateway';

export const DELETE: RequestHandler = async ({ request, params, cookies, fetch }) => {
	if (!cookies.get('idToken'))
		return Response.json({ message: 'Sign in required.' }, { status: 401 });
	const body = await request.json().catch(() => undefined);
	if (params.id !== body?.item?.id) {
		return Response.json({ message: 'Verse set ID does not match the request.' }, { status: 400 });
	}

	return proxySetRequest(fetch, `/sets/${encodeURIComponent(params.id)}`, {
		method: 'DELETE',
		body: JSON.stringify({ item: { id: params.id }, tableName: 'VerseSets' })
	});
};
