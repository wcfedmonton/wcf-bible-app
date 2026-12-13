import { z } from 'zod';
import { isLocalPublishedSet } from '../collaboration/publishedSet';
import { tlsEndpoint } from '../collaboration/transportConfig';
import type { VerseSet } from '../utils';

const capabilities = z.object({
	version: z.literal(1),
	atomicPublication: z.literal(true),
	ownerConditionalDeletion: z.literal(true)
});
const persistedSet = z.object({
	id: z.string().uuid(),
	name: z.string(),
	lastEdited: z.string(),
	verses: z.array(
		z.object({
			verseSetId: z.string(),
			orderId: z.number().finite(),
			text: z.string(),
			translation: z.string(),
			verseReference: z.string()
		})
	)
});
const failure = (message: string, status: number) =>
	Response.json({ message }, { status, headers: { 'Cache-Control': 'no-store' } });

export function atomicSetGateway(endpoint: string, token: string, requestFetch = fetch) {
	const base = tlsEndpoint(endpoint, 'https:');
	if (!base) return;
	const send = (path: string, method = 'GET', body?: object) =>
		requestFetch(`${base.href.replace(/\/$/, '')}/collaboration/${path}`, {
			method,
			body: body ? JSON.stringify(body) : undefined,
			headers: { Authorization: token, 'Content-Type': 'application/json' },
			redirect: 'error',
			signal: AbortSignal.timeout(5000)
		}).catch(() => undefined);

	return {
		async available() {
			const response = await send('capabilities');
			return Boolean(
				response?.ok && capabilities.safeParse(await response.json().catch(() => null)).success
			);
		},
		async publish(snapshot: VerseSet) {
			if (!isLocalPublishedSet(snapshot.id)) return failure('Invalid snapshot ID.', 502);
			// The sidecar ID is stable for the retry key. The gateway owns the regular set ID.
			const id = snapshot.id.slice('published-'.length);
			const set: VerseSet = {
				...snapshot,
				id,
				verses: snapshot.verses.map((verse) => ({ ...verse, verseSetId: id }))
			};
			const response = await send(`publications/${id}`, 'PUT', { set });
			if (response?.status === 401 || response?.status === 403) {
				return failure('The verse-set gateway denied publication.', response.status);
			}
			if (response?.status === 410)
				return failure(
					'The previously published copy was deleted. Choose Publish set again to create a new copy.',
					410
				);
			if (!response?.ok)
				return failure(
					'Could not confirm the published set. Retry to reuse the same snapshot.',
					502
				);
			const parsed = persistedSet.safeParse((await response.json().catch(() => null))?.set);
			const ordered = parsed.success
				? [...parsed.data.verses].sort((a, b) => a.orderId - b.orderId)
				: [];
			if (
				!parsed.success ||
				parsed.data.id !== id ||
				parsed.data.name !== set.name ||
				ordered.length !== set.verses.length ||
				ordered.some((verse, index) => {
					const expected = set.verses[index];
					return (
						verse.verseSetId !== id ||
						verse.orderId !== expected.orderId ||
						verse.verseReference !== expected.verseReference ||
						verse.translation !== expected.translation ||
						verse.text !== expected.text
					);
				})
			) {
				return failure(
					'The gateway returned an invalid publication response. Retry to confirm the snapshot.',
					502
				);
			}
			return Response.json({ set: parsed.data }, { headers: { 'Cache-Control': 'no-store' } });
		},
		async deleteWholeSet(id: string) {
			const response = await send(`sets/${encodeURIComponent(id)}`, 'DELETE');
			if (response?.ok) return Response.json({ message: 'Verse set deleted.' });
			if (response?.status === 401 || response?.status === 403 || response?.status === 404) {
				return failure('The verse-set gateway denied deletion.', response.status);
			}
			return failure('Could not confirm deletion. Retry to check the set.', 502);
		}
	};
}
