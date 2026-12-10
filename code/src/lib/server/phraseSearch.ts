const maxSuggestions = 20;

// Common connecting words may be missing from a remembered quote.
const connectingWords = new Set(
	'a an and as at by for from i in is it of on or that the to was when with you your'.split(' ')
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

// Keep word search available when topic search is down. Require more overlap for longer queries.
export function findKeywordMatches(
	query: string,
	translation: string | null,
	editions: PhraseEdition[]
) {
	const keywords = [...new Set(normalizePhrase(query).split(' '))].filter(
		(word) => word.length >= 3 && !connectingWords.has(word)
	);
	if (keywords.length < 2 || keywords.length > 12) return [];

	const words = new RegExp('\\b(?:' + keywords.join('|') + ')\\b', 'g');
	const minimum = Math.ceil(keywords.length / 2);
	const matches = new Map<string, number>();

	for (const edition of editions) {
		const preferred = Number(edition.translation === translation);
		for (const row of edition.rows) {
			const separator = row.indexOf('\t');
			const count = new Set(row.slice(separator + 1).match(words)).size;
			if (count < minimum) continue;
			const reference = row.slice(0, separator);
			const score = count * 2 + preferred;
			if (score > (matches.get(reference) ?? 0)) matches.set(reference, score);
		}
	}

	return [...matches]
		.sort((left, right) => right[1] - left[1])
		.slice(0, maxSuggestions)
		.map(([reference]) => reference);
}
