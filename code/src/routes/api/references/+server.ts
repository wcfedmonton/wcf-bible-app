import { getSearchResults } from 'biblesdk';
import USFM from '$lib/shared/USFM.json' with { type: 'json' };
import { findPhraseMatches, normalizePhrase } from '$lib/server/phraseSearch';
import asv from '$lib/server/phrase-index/ASV.txt?raw';
import bsb from '$lib/server/phrase-index/BSB.txt?raw';
import kjv from '$lib/server/phrase-index/KJV.txt?raw';
import type { RequestHandler } from './$types';

const editions = [
	{ translation: 'BSB', rows: bsb.trimEnd().split(/\r?\n/) },
	{ translation: 'KJV', rows: kjv.trimEnd().split(/\r?\n/) },
	{ translation: 'ASV', rows: asv.trimEnd().split(/\r?\n/) }
];
const bookNames = new Map(Object.entries(USFM).map(([name, code]) => [code, name]));

export const GET: RequestHandler = async ({ url }) => {
	const query = url.searchParams.get('query')?.trim();
	if (!query || !normalizePhrase(query)) return Response.json({ suggestions: [] });

	const matches = findPhraseMatches(query, url.searchParams.get('translation'), editions);
	if (matches.length) return Response.json({ suggestions: matches });

	try {
		// The SDK interpolates its argument directly into the upstream query string.
		const results = await getSearchResults(encodeURIComponent(query));
		const suggestions = results.flatMap(({ book, chapter, verse }) => {
			const name = bookNames.get(book);
			return name ? [name + ' ' + chapter + ':' + verse] : [];
		});
		return Response.json({ suggestions: [...new Set(suggestions)] });
	} catch {
		return Response.json(
			{ suggestions: [], message: 'The reference provider is unavailable.' },
			{ status: 502 }
		);
	}
};
