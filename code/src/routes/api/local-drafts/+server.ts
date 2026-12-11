import { error, json } from '@sveltejs/kit';
import { localCollaboration } from '$lib/server/localCollaboration';
import type { VerseSet } from '$lib/utils';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	const collaboration = localCollaboration(event);
	if (!collaboration) error(404);
	if (event.request.headers.get('origin') !== event.url.origin) error(403);
	const input = await event.request.json().catch(() => null);
	if (typeof input?.sourceId !== 'string') error(400, 'Choose a source verse set.');

	const response = await event.fetch(`/api/users/${encodeURIComponent(collaboration.owner)}/sets`);
	if (!response.ok) error(502, 'Could not load the source verse set.');
	const sets: VerseSet[] = await response.json();
	const source = sets.find((set) => set.id === input.sourceId);
	if (!source) error(404, 'Source verse set unavailable.');
	const draft = await collaboration
		.create(source)
		.catch(() => error(502, 'Could not create the shared draft.'));
	return json(draft, { headers: { 'Cache-Control': 'no-store' } });
};
