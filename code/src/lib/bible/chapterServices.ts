import bookMap from '$lib/shared/OSIS.json';
import { parseQuery } from '$lib/shared/format';
import type { OSISReference } from '$lib/shared/format';
import type { BibleTranslation, Verse } from '$lib/server/bible';

type FetchChapterParams = {
	input: string;
	verseData: Verse[];
	verseLimit: number;
	verseReference: string;
	selectedVerseIndex: number;
	translation: BibleTranslation;
	fetch?: typeof globalThis.fetch; // a 'fetch' field is included because a different 'fetch' fn is used on the server
};

export type FetchChapterResult = {
	verseData: Verse[];
	verseLimit: number;
	osis: OSISReference;
	verseReference: string;
	selectedVerseIndex: number;
};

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

	const fetchFn = options.fetch ?? fetch;

	const params = new URLSearchParams({
		query: `${osis.book}.${osis.chapter}`, // normalize the query to increase cache hits
		translation: options.translation
	});

	const res = await fetchFn(`api/verses?${params.toString()}`);
	const resolved = await res.json();

	const verseData: Verse[] = resolved.verses;
	if (verseData.length === 0) return;
	const verseLimit = verseData.length;
	const selectedVerseIndex = Math.max(
		0,
		verseData.findIndex((verse) => String(verse.id) === String(osis.selectedVerse))
	);

	const verseReference = getVerseReference(verseData, osis, selectedVerseIndex);

	return {
		osis,
		verseData,
		verseLimit,
		verseReference,
		selectedVerseIndex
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
export async function fetchVerse(query: string, translation: string) {
	const osis = parseQuery(query)!;

	if (!osis) return;

	const params = new URLSearchParams({
		query: `${osis.book}.${osis.chapter}`, // normalize the query to increase cache hits
		translation: translation
	});

	const res = await fetch(`api/verses?${params.toString()}`);
	const { verses } = await res.json();

	return verses.find((verse: { id: number; text: string }) => verse.id === osis.selectedVerse);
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
