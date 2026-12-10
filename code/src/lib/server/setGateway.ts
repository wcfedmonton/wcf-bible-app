import { GATEWAY_ENDPOINT } from '$env/static/private';

export async function proxySetRequest(
	requestFetch: typeof fetch,
	path: string,
	init: RequestInit,
	successStatus = 200
) {
	try {
		const upstream = await requestFetch(`${GATEWAY_ENDPOINT}${path}`, init);
		if (!upstream.ok) {
			const status = upstream.status >= 400 ? upstream.status : 502;
			return Response.json({ message: 'The verse set request failed.' }, { status });
		}
		if (init.method === 'GET') {
			const sets = await upstream.json();
			if (!Array.isArray(sets))
				return Response.json({ message: 'Invalid verse set response.' }, { status: 502 });
			return Response.json(sets);
		}
		return Response.json({ message: 'Verse set request completed.' }, { status: successStatus });
	} catch {
		return Response.json({ message: 'The verse set service is unavailable.' }, { status: 502 });
	}
}
