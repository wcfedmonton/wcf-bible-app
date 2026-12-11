import { GATEWAY_ENDPOINT } from '$env/static/private';
import { error } from '@sveltejs/kit';

export async function POST({ request, fetch }) {
	const body = await request.json();

	const response = await fetch(`${GATEWAY_ENDPOINT}/sets/${body.item.verseSetId}/verses`, {
		method: 'POST',
		body: JSON.stringify(body)
	});
	if (!response.ok) error(response.status >= 400 ? response.status : 502, 'Could not add verse.');

	return new Response(JSON.stringify({ message: 'Verse added to set successfully.' }), {
		status: 200,
		headers: {
			'Content-Type': 'application/json'
		}
	});
}

export async function DELETE({ request, fetch }) {
	const body = await request.json();

	const response = await fetch(`${GATEWAY_ENDPOINT}/sets/${body.item.verseSetId}/verses`, {
		method: 'DELETE',
		body: JSON.stringify(body)
	});
	if (!response.ok)
		error(response.status >= 400 ? response.status : 502, 'Could not delete verse.');

	return new Response(JSON.stringify({ message: 'Verse deleted successfully.' }), {
		status: 200,
		headers: {
			'Content-Type': 'application/json'
		}
	});
}
