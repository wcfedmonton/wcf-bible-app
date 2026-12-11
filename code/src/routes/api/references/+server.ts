import USFM from '$lib/shared/USFM.json' with { type: 'json' };
import { findKeywordMatches, findPhraseMatches, normalizePhrase } from '$lib/server/phraseSearch';
import asv from '$lib/server/phrase-index/ASV.txt?raw';
import bsb from '$lib/server/phrase-index/BSB.txt?raw';
import kjv from '$lib/server/phrase-index/KJV.txt?raw';
import type { RequestHandler } from './$types';
import { errorDetails, logEvent, observe } from '$lib/server/observability';

const editions = [
	{ translation: 'BSB', rows: bsb.trimEnd().split(/\r?\n/) },
	{ translation: 'KJV', rows: kjv.trimEnd().split(/\r?\n/) },
	{ translation: 'ASV', rows: asv.trimEnd().split(/\r?\n/) }
];
const bookNames = new Map(Object.entries(USFM).map(([name, code]) => [code, name]));

export const GET: RequestHandler = async ({ url, request }) => {
	const query = url.searchParams.get('query')?.trim();
	if (!query || !normalizePhrase(query)) return Response.json({ suggestions: [] });

	const translation = url.searchParams.get('translation');
	const matches = findPhraseMatches(query, translation, editions);
	if (matches.length) return Response.json({ suggestions: matches });

	try {
		const endpoint = new URL('https://api.biblesdk.com/search');
		endpoint.searchParams.set('query', query);
		const response = await observe('GET api.biblesdk.com', () =>
			fetch(endpoint, {
				headers: { Accept: 'application/json' },
				signal: AbortSignal.any([request.signal, AbortSignal.timeout(3000)])
			})
		);
		if (!response.ok) throw new Error('Topic search request failed');
		const payload: { matches?: unknown } = await response.json();
		if (!Array.isArray(payload?.matches)) throw new Error('Invalid topic search response');

		const suggestions = new Set<string>();
		for (const match of payload.matches) {
			const name = bookNames.get(match?.book);
			if (name && Number.isInteger(match.chapter) && Number.isInteger(match.verse)) {
				suggestions.add(name + ' ' + match.chapter + ':' + match.verse);
			}
		}
		return Response.json({ suggestions: [...suggestions] });
	} catch (error) {
		logEvent('warn', 'references.keyword_fallback', errorDetails(error));
		return Response.json({ suggestions: findKeywordMatches(query, translation, editions) });
	}
};
