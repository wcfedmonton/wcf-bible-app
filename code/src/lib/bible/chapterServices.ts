import bookMap from '$lib/shared/OSIS.json';
import { parseQuery } from '$lib/shared/format';
import type { OSISReference } from '$lib/shared/format';
import type { BibleTranslation, Verse } from '$lib/server/bible';

type FetchChapterParams = {
	input: string;
	translation: BibleTranslation;
	signal?: AbortSignal;
	fetch?: typeof globalThis.fetch; // a 'fetch' field is included because a different 'fetch' fn is used on the server
};

export type FetchChapterResult = {
	verseData: Verse[];
	verseLimit: number;
	osis: OSISReference;
	verseReference: string;
	selectedVerseIndex: number;
	displayTranslation?: BibleTranslation;
};

export class TranslationUnavailableError extends Error {}

export async function fetchChapterVerses(
	osis: OSISReference,
	translation: string,
	fetchFn = fetch,
	signal?: AbortSignal,
	verse?: number
): Promise<{ verses: Verse[]; numVerses: number; fallbackTranslation?: BibleTranslation }> {
	const params = new URLSearchParams({
		query: `${osis.book}.${osis.chapter}`,
		translation
	});
	if (verse !== undefined) params.set('verse', String(verse));
	const response = await fetchFn(`api/verses?${params}`, { signal });
	if (!response.ok) {
		if (response.status === 503) {
			const error = await response.json().catch(() => null);
			if (error?.code === 'BIBLE_EDITION_UNAVAILABLE' && typeof error.message === 'string') {
				throw new TranslationUnavailableError(error.message);
			}
		}
		throw new Error('Could not load chapter');
	}

	const { verses, numVerses, fallbackTranslation } = await response.json();
	if (!Array.isArray(verses)) throw new Error('Invalid chapter response');
	return { verses, numVerses, fallbackTranslation };
}

/**
 * Fetches and initializes chapter verse data for a parsed Bible reference and selected translation.
 *
 * @param input - A Bible reference string (e.g., "gen 1 1") to be parsed into book and chapter information.
 * @param translation - The selected Bible translation identifier used to fetch the corresponding chapter data.
 */
export async function fetchChapter(
	options: FetchChapterParams
): Promise<FetchChapterResult | undefined> {
	const osis = parseQuery(options.input)!;
	if (!osis) return;

	const {
		verses: verseData,
		numVerses: verseLimit,
		fallbackTranslation
	} = await fetchChapterVerses(osis, options.translation, options.fetch, options.signal);
	if (!verseData.length) return;
	const selectedVerseIndex = Math.max(
		verseData.findIndex((verse) => Number(verse.id) === osis.selectedVerse),
		0
	);
	const verseReference = getVerseReference(verseData, osis, selectedVerseIndex);

	return {
		osis,
		verseData,
		verseLimit,
		verseReference,
		selectedVerseIndex,
		displayTranslation: fallbackTranslation
	};
}

/**
 * Fetches a specific verse based on a user query and translation.
 *
 * @param {string} query - A verse query string (e.g., "John 3:16").
 * @param {string} translation - The Bible translation identifier to fetch from the API.
 * @returns {Promise<{ id: number, text: string } | undefined>}
 * A promise resolving to the matching verse object if found, otherwise `undefined`.
 */
export async function fetchVerse(query: string, translation: string, signal?: AbortSignal) {
	const osis = parseQuery(query)!;

	if (!osis) return;

	const { verses, fallbackTranslation } = await fetchChapterVerses(
		osis,
		translation,
		fetch,
		signal,
		osis.selectedVerse
	);
	const verse = verses.find((verse) => verse.id === osis.selectedVerse);
	return verse && { ...verse, translation: fallbackTranslation ?? translation };
}

/** Resolves and returns a valid selected verse reference.*/
export function getVerseReference(
	verseData: Verse[],
	osis: OSISReference,
	selectedVerseIndex: number
): string {
	const verseNumber = verseData[selectedVerseIndex]?.id ?? verseData[0]?.id;

	return `${bookMap[osis.book as keyof typeof bookMap]} ${osis.chapter}:${verseNumber}`;
}
