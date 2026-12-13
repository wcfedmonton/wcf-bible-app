import { error } from '@sveltejs/kit';
import { collaborationResponse, localCollaboration } from '$lib/server/localCollaboration';
import type { VerseSet } from '$lib/utils';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	const collaboration = await localCollaboration(event);
	if (!collaboration) error(401);
	if (event.request.headers.get('origin') !== event.url.origin) error(403);
	const input = await event.request.json().catch(() => null);
	if (typeof input?.sourceId !== 'string' || typeof input.email !== 'string')
		error(400, 'Choose a set and enter an email.');

	const response = await event.fetch(`/api/users/${encodeURIComponent(collaboration.owner)}/sets`);
	if (!response.ok) error(502, 'Could not load the source verse set.');
	const sets: VerseSet[] = await response.json();
	const source = sets.find((set) => set.id === input.sourceId);
	if (!source) error(404, 'Source verse set unavailable.');
	return collaborationResponse(collaboration.create(source, input.email));
};
