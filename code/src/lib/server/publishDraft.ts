import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { z } from 'zod';
import { parseQuery } from '$lib/shared/format';
import { getVerses, isBibleTranslation } from '$lib/server/bible';
import { collaborationResponse, localCollaboration } from '$lib/server/localCollaboration';
import { logEvent } from '$lib/server/observability';
import type { DraftVerse } from '$lib/collaboration/verseDraft';
import type { VerseSet } from '$lib/utils';

type LocalCollaboration = NonNullable<Awaited<ReturnType<typeof localCollaboration>>>;
type PublicationOutcome =
	| 'committed'
	| 'invalid_request'
	| 'sync_prepare_failed'
	| 'sync_complete_failed'
	| 'passage_unavailable'
	| 'provider_failure'
	| 'gateway_denied'
	| 'gateway_unconfirmed'
	| 'publication_deleted';

export async function publishDraft(local: LocalCollaboration, id: string, key: unknown) {
	const started = performance.now();
	const finish = (response: Response, outcome: PublicationOutcome) => {
		if (local.mode === 'hosted' || env.COLLABORATION_LOCAL_LOG === '1') {
			logEvent(
				response.status >= 500 ? 'error' : response.ok ? 'info' : 'warn',
				'collaboration.publication',
				{
					mode: local.mode,
					outcome,
					status: response.status,
					durationMs: Math.round(performance.now() - started)
				}
			);
		}
		return response;
	};
	const confirmGateway = (response: Response) => {
		if (response.ok) return finish(response, 'committed');
		if (response.status === 410) return finish(response, 'publication_deleted');
		if (response.status === 401 || response.status === 403) {
			return finish(response, 'gateway_denied');
		}
		return finish(response, 'gateway_unconfirmed');
	};

	if (!z.string().uuid().safeParse(key).success)
		return finish(
			json({ message: 'Invalid publish request.' }, { status: 400 }),
			'invalid_request'
		);
	const prepared = await collaborationResponse(
		local.request(`/${id}/publish`, 'POST', JSON.stringify({ key }))
	);
	if (prepared.status === 405)
		return finish(
			json(
				{
					message:
						'The sync service does not support publishing. Update the sync service and try again.'
				},
				{ status: 503 }
			),
			'sync_prepare_failed'
		);
	if (!prepared.ok)
		return finish(
			prepared,
			prepared.status === 410 ? 'publication_deleted' : 'sync_prepare_failed'
		);
	const snapshot = (await prepared.json().catch(() => null)) as {
		set?: VerseSet;
		verses?: DraftVerse[];
	} | null;
	if (snapshot?.set) {
		if (local.gateway) return confirmGateway(await local.gateway.publish(snapshot.set));
		return finish(
			json({ set: snapshot.set }, { headers: { 'Cache-Control': 'no-store' } }),
			'committed'
		);
	}
	if (!Array.isArray(snapshot?.verses))
		return finish(
			json({ message: 'Could not prepare the shared draft.' }, { status: 502 }),
			'sync_prepare_failed'
		);

	const lookups = new Map<string, Promise<string>>();
	const texts: string[] = [];
	try {
		const { verses } = snapshot;
		for (let offset = 0; offset < verses.length; offset += 6) {
			const resolved = await Promise.all(
				verses.slice(offset, offset + 6).map((entry) => {
					const lookupKey = JSON.stringify([entry.reference, entry.translation]);
					const pending = lookups.get(lookupKey) ?? fetchText(entry);
					lookups.set(lookupKey, pending);
					return pending;
				})
			);
			texts.push(...resolved);
		}
	} catch (error) {
		return finish(
			json(
				{
					message: 'Could not load every verse in its selected translation. Try publishing again.'
				},
				{ status: 503 }
			),
			error instanceof PassageUnavailable ? 'passage_unavailable' : 'provider_failure'
		);
	}

	const completed = await collaborationResponse(
		local.request(`/${id}/complete`, 'POST', JSON.stringify({ key, texts }))
	);
	if (!completed.ok)
		return finish(
			completed,
			completed.status === 410 ? 'publication_deleted' : 'sync_complete_failed'
		);
	if (!local.gateway) return finish(completed, 'committed');
	const staged = (await completed.json().catch(() => null))?.set;
	if (!staged)
		return finish(
			json({ message: 'Could not confirm the prepared snapshot. Try again.' }, { status: 502 }),
			'sync_complete_failed'
		);
	return confirmGateway(await local.gateway.publish(staged));
}

class PassageUnavailable extends Error {}

async function fetchText({ reference, translation }: DraftVerse) {
	const osis = parseQuery(reference);
	if (!osis?.verseProvided || !isBibleTranslation(translation)) throw new PassageUnavailable();
	const result = await getVerses(osis, translation, true);
	if (result.fallbackTranslation) throw new Error('Requested translation provider unavailable.');
	const verse = result.verses.find(({ id }) => id === osis.selectedVerse);
	if (!verse?.text.trim()) throw new PassageUnavailable();
	return verse.text;
}
