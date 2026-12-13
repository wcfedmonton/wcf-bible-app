import type { RequestHandler } from './$types';
import { z } from 'zod';
import { proxySetRequest } from '$lib/server/setGateway';
import { isLocalPublishedSet } from '$lib/collaboration/publishedSet';
import { localPublishedMutation } from '$lib/server/localPublishedMutation';

const key = z.object({ verseSetId: z.string().min(1), orderId: z.number().finite() });
const verse = key.extend({
	text: z.string(),
	translation: z.string().min(1),
	verseReference: z.string().min(1)
});

const updateVerse: RequestHandler = async (event) => {
	const { request, params, cookies, fetch } = event;
	if (!cookies.get('idToken'))
		return Response.json({ message: 'Sign in required.' }, { status: 401 });
	const body = await request.json().catch(() => undefined);
	const parsed = (request.method === 'POST' ? verse : key).safeParse(body?.item);
	if (!parsed.success || parsed.data.verseSetId !== params.id) {
		return Response.json(
			{ message: 'Invalid verse data or mismatched verse set ID.' },
			{ status: 400 }
		);
	}

	if (isLocalPublishedSet(params.id))
		return localPublishedMutation(event, `/${params.id}/verses`, parsed.data);
	return proxySetRequest(fetch, `/sets/${encodeURIComponent(params.id)}/verses`, {
		method: request.method,
		body: JSON.stringify({ item: parsed.data, tableName: 'Verses' })
	});
};

export const POST = updateVerse;
export const DELETE = updateVerse;
