import { error } from '@sveltejs/kit';
import { z } from 'zod';
import { collaborationResponse, localCollaboration } from '$lib/server/localCollaboration';
import { publishDraft } from '$lib/server/publishDraft';
import type { RequestHandler } from './$types';

const forward: RequestHandler = async (event) => {
	const { id, action } = event.params;
	const method = event.request.method;
	if (!z.string().uuid().safeParse(id).success) error(404);
	if (method !== 'GET' && event.request.headers.get('origin') !== event.url.origin) error(403);
	const local = await localCollaboration(event);
	if (!local) error(401);
	if (action === 'publish' && method === 'POST') {
		const input = await event.request.json().catch(() => null);
		return publishDraft(local, id!, input?.key);
	}
	if (
		!(
			action === 'access' ||
			(action === 'ticket' && method === 'GET') ||
			(!action && method === 'DELETE')
		)
	)
		error(404);
	let body: string | undefined;
	if (action === 'access' && method !== 'GET') {
		const input = await event.request.json().catch(() => null);
		if (typeof input?.email !== 'string' || input.email.length > 254)
			error(400, 'Enter an email address.');
		body = JSON.stringify({ email: input.email });
	}
	return collaborationResponse(local.request(`/${id}${action ? '/' + action : ''}`, method, body));
};
export const GET = forward;
export const PUT = forward;
export const DELETE = forward;
export const POST = forward;
