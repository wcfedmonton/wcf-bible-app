import type { RequestEvent } from '@sveltejs/kit';
import { collaborationResponse, localCollaboration } from './localCollaboration';

export async function localPublishedMutation(
	event: Pick<RequestEvent, 'request' | 'cookies' | 'url'>,
	path: string,
	item?: object
) {
	const local = await localCollaboration(event);
	if (event.request.headers.get('origin') !== event.url.origin || local?.mode !== 'local') {
		return Response.json(
			{ message: 'Only the owner can change a published set.' },
			{ status: 403 }
		);
	}
	return collaborationResponse(
		local.published(path, event.request.method, item && JSON.stringify(item))
	);
}
