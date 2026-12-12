import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { parseQuery } from '$lib/shared/format';
import { getVerses, isBibleTranslation } from '$lib/server/bible';
import { collaborationResponse, localCollaboration } from '$lib/server/localCollaboration';
import type { DraftVerse } from '$lib/collaboration/verseDraft';
import type { VerseSet } from '$lib/utils';

type LocalCollaboration = NonNullable<Awaited<ReturnType<typeof localCollaboration>>>;

export async function publishDraft(local: LocalCollaboration, id: string, key: unknown) {
	if (!z.string().uuid().safeParse(key).success)
		return json({ message: 'Invalid publish request.' }, { status: 400 });
	const prepared = await collaborationResponse(
		local.request(`/${id}/publish`, 'POST', JSON.stringify({ key }))
	);
	if (prepared.status === 405)
		return json(
			{
				message:
					'The local sync service does not support publishing. Restart it with npm run dev:collaboration on this feature branch.'
			},
			{ status: 503 }
		);
	if (!prepared.ok) return prepared;
	const { set, verses } = (await prepared.json()) as { set?: VerseSet; verses?: DraftVerse[] };
	if (set && local.gateway) return local.gateway.publish(set);
	if (set) return json({ set }, { headers: { 'Cache-Control': 'no-store' } });
	if (!verses) return json({ message: 'Could not prepare the shared draft.' }, { status: 502 });

	const lookups = new Map<string, Promise<string>>();
	const texts: string[] = [];
	try {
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
	} catch {
		return json(
			{ message: 'Could not load every verse in its selected translation. Try publishing again.' },
			{ status: 503 }
		);
	}

	const completed = await collaborationResponse(
		local.request(`/${id}/complete`, 'POST', JSON.stringify({ key, texts }))
	);
	if (!completed.ok || !local.gateway) return completed;
	const staged = (await completed.json().catch(() => null))?.set;
	if (!staged)
		return json(
			{ message: 'Could not confirm the prepared snapshot. Try again.' },
			{ status: 502 }
		);
	return local.gateway.publish(staged);
}

async function fetchText({ reference, translation }: DraftVerse) {
	const osis = parseQuery(reference);
	if (!osis?.verseProvided || !isBibleTranslation(translation)) throw new Error('Invalid verse.');
	const result = await getVerses(osis, translation, true);
	const verse = result.verses.find(({ id }) => id === osis.selectedVerse);
	if (!verse?.text.trim() || result.fallbackTranslation)
		throw new Error('Translation unavailable.');
	return verse.text;
}
