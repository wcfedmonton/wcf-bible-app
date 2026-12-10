const maxSuggestions = 20;

// Common connecting words may be missing from a remembered quote.
const connectingWords = new Set(
	'a an and as at by for from i in is it of on or that the to was with you your'.split(' ')
);

export function normalizePhrase(text: string): string {
	return text
		.normalize('NFKD')
		.toLowerCase()
		.replace(/[\p{M}'’]/gu, '')
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();
}

export type PhraseEdition = {
	translation: string;
	// Each line contains a reference and its normalized verse text, separated by a tab.
	rows: string[];
};

export function findPhraseMatches(
	query: string,
	translation: string | null,
	editions: PhraseEdition[]
): string[] {
	const phrase = normalizePhrase(query);
	if (!phrase) return [];

	const preferred = editions.find((edition) => edition.translation === translation);
	const ordered = preferred
		? [preferred, ...editions.filter((edition) => edition !== preferred)]
		: editions;
	const keywords = phrase.split(' ').filter((word) => !connectingWords.has(word));
	const closePhrase =
		keywords.length >= 3 && keywords.length <= 8
			? new RegExp(' ' + keywords.join(' (?:[a-z0-9]+ ){0,4}') + ' ')
			: undefined;
	const suggestions = new Set<string>();

	for (const matches of [
		(text: string) => text.includes(' ' + phrase + ' '),
		...(closePhrase ? [(text: string) => closePhrase.test(text)] : [])
	]) {
		for (const { rows } of ordered) {
			for (const row of rows) {
				const separator = row.indexOf('\t');
				const text = ' ' + row.slice(separator + 1) + ' ';
				if (matches(text)) suggestions.add(row.slice(0, separator));
				if (suggestions.size === maxSuggestions) return [...suggestions];
			}
		}
	}
	return [...suggestions];
}
