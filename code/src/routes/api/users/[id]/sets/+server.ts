import type { RequestHandler } from './$types';
import { proxySetRequest } from '$lib/server/setGateway';

export const GET: RequestHandler = ({ params, cookies }) => {
	const token = cookies.get('idToken');
	if (!token) return Response.json({ message: 'Sign in required.' }, { status: 401 });

	return proxySetRequest(fetch, `/users/${encodeURIComponent(params.id)}/sets`, {
		method: 'GET',
		headers: { Authorization: token }
	});
};
