import { GATEWAY_ENDPOINT } from '$env/static/private';
import { error } from '@sveltejs/kit';

export async function POST({ request, fetch }) {
	const response = await fetch(`${GATEWAY_ENDPOINT}/sets`, {
		method: 'POST',
		body: JSON.stringify(await request.json())
	});
	if (!response.ok)
		error(response.status >= 400 ? response.status : 502, 'Could not save verse set.');

	return new Response(JSON.stringify({ message: 'Set sucessfuly created.' }), {
		status: 201,
		headers: {
			'Content-Type': 'application/json'
		}
	});
}
