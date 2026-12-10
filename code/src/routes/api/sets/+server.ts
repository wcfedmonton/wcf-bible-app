import type { RequestHandler } from './$types';
import { z } from 'zod';
import { proxySetRequest } from '$lib/server/setGateway';

const set = z.object({ id: z.string().min(1), name: z.string(), lastEdited: z.string() });

export const POST: RequestHandler = async ({ request, cookies, fetch }) => {
	if (!cookies.get('idToken'))
		return Response.json({ message: 'Sign in required.' }, { status: 401 });
	const body = await request.json().catch(() => undefined);
	const parsed = set.safeParse(body?.item);
	if (!parsed.success) return Response.json({ message: 'Invalid verse set.' }, { status: 400 });
	return proxySetRequest(
		fetch,
		'/sets',
		{
			method: 'POST',
			body: JSON.stringify({ item: parsed.data, tableName: 'VerseSets' })
		},
		201
	);
};
