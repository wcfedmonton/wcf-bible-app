import { GATEWAY_ENDPOINT } from '$env/static/private';
import { error } from '@sveltejs/kit';

export async function DELETE({ request, fetch }) {
	const body = await request.json();

	const response = await fetch(`${GATEWAY_ENDPOINT}/sets/${body.item.id}`, {
		method: 'DELETE',
		body: JSON.stringify(body)
	});
	if (!response.ok)
		error(response.status >= 400 ? response.status : 502, 'Could not delete verse set.');

	return new Response(JSON.stringify({ message: 'Set deleted sucessfully.' }), {
		status: 200,
		headers: {
			'Content-Type': 'application/json'
		}
	});
}
