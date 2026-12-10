import * as lang from 'bible-passage-reference-parser/esm/lang/en.js';
import { bcv_parser } from 'bible-passage-reference-parser/esm/bcv_parser.js';

import bookMap from '$lib/shared/OSIS.json';
import { parseQuery } from '$lib/shared/format';

export class VerseSearchUnavailableError extends Error {}

/** Generates auto-suggestions for Bible verse references based on user input.*/
export async function generateAutoSuggestions(
	userInput: string,
	signal?: AbortSignal,
	translation?: string
): Promise<string[]> {
	const bcv = new bcv_parser(lang);
	const {
		entities,
		passage: { books: parsed }
	} = bcv.parse(userInput);

	// A book abbreviation in a quote (such as "so") is not a chapter reference.
	const bookOnly = parsed[0]?.value.toLowerCase() === userInput.trim().toLowerCase();
	const hasChapter = entities.some(
		(entity: { passages: { start: { c?: number } }[] }) => entity.passages[0]?.start.c !== undefined
	);
	if (!bookOnly && !hasChapter) {
		const params = new URLSearchParams({ query: userInput });
		if (translation) params.set('translation', translation);
		const searchSignal = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(5000)]);
		try {
			const res = await fetch(`/api/references?${params.toString()}`, { signal: searchSignal });
			const { suggestions, code, message } = await res.json();
			if (code === 'BIBLE_SEARCH_UNAVAILABLE' && typeof message === 'string') {
				throw new VerseSearchUnavailableError(message);
			}
			if (!res.ok || !Array.isArray(suggestions)) throw new Error('Invalid search response');
			return suggestions.filter(
				(suggestion: unknown): suggestion is string =>
					typeof suggestion === 'string' && parseQuery(suggestion) !== null
			);
		} catch (error) {
			signal?.throwIfAborted();
			if (error instanceof VerseSearchUnavailableError) throw error;
			throw new VerseSearchUnavailableError('Verse search is temporarily unavailable. Try again.');
		}
	}

	let autoSuggestions: string[] = []; // clear the previous suggestions

	if (parsed[0]) {
		const parsedResult = parseQuery(userInput)!;
		const passageReferences: string[] = parsed[0].parsed;

		// assume every suggested book has the requested chapter/verse
		passageReferences.forEach((book) => {
			if (parsedResult && parsedResult.verseProvided) {
				autoSuggestions.push(
					`${bookMap[book as keyof typeof bookMap]} ${parsedResult.chapter}:${parsedResult.selectedVerse}`
				);
			} else if (parsedResult && !parsedResult.verseProvided) {
				autoSuggestions.push(`${bookMap[book as keyof typeof bookMap]} ${parsedResult.chapter}`);
			}
		});

		autoSuggestions = autoSuggestions
			.filter((suggestion) => parseQuery(suggestion) !== null) // verify that the suggestions are valid
			.sort();
	}

	return autoSuggestions;
}
