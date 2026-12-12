import type { RequestHandler } from './$types';
import { proxySetRequest } from '$lib/server/setGateway';
import { isLocalPublishedSet } from '$lib/collaboration/publishedSet';
import { localPublishedMutation } from '$lib/server/localPublishedMutation';
import { collaborationMode, localCollaboration } from '$lib/server/localCollaboration';

export const DELETE: RequestHandler = async (event) => {
	const { request, params, cookies, fetch } = event;
	if (!cookies.get('idToken'))
		return Response.json({ message: 'Sign in required.' }, { status: 401 });
	const body = await request.json().catch(() => undefined);
	if (params.id !== body?.item?.id) {
		return Response.json({ message: 'Verse set ID does not match the request.' }, { status: 400 });
	}

	if (isLocalPublishedSet(params.id)) return localPublishedMutation(event, `/${params.id}`);
	if (body.item.wholeSet === true || collaborationMode(event.url) === 'hosted') {
		if (request.headers.get('origin') !== event.url.origin) {
			return Response.json({ message: 'Wrong request origin.' }, { status: 403 });
		}
		const local = await localCollaboration(event);
		if (!local?.gateway) {
			return Response.json({ message: 'Atomic deletion is unavailable.' }, { status: 503 });
		}
		return local.gateway.deleteWholeSet(params.id);
	}
	return proxySetRequest(fetch, `/sets/${encodeURIComponent(params.id)}`, {
		method: 'DELETE',
		body: JSON.stringify({ item: { id: params.id }, tableName: 'VerseSets' })
	});
};
