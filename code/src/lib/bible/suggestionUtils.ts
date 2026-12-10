import * as lang from 'bible-passage-reference-parser/esm/lang/en.js';
import { bcv_parser } from 'bible-passage-reference-parser/esm/bcv_parser.js';

import bookMap from '$lib/shared/OSIS.json';
import { parseQuery } from '$lib/shared/format';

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
		const res = await fetch(`api/references?${params.toString()}`, { signal });
		if (signal && !res.ok) throw new Error('Could not search for references');
		const { suggestions } = await res.json();
		if (signal && !Array.isArray(suggestions)) throw new Error('Invalid search response');

		// results must be filtered since sometimes the Bible SDK returns invalid references
		return suggestions?.filter((suggestion: string) => parseQuery(suggestion) !== null);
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
