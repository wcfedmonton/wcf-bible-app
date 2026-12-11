import { json, type RequestHandler } from '@sveltejs/kit';
import {
	BibleEditionUnavailableError,
	BibleProviderError,
	getVerses,
	isBibleTranslation
} from '$lib/server/bible';
import { parseQuery } from '$lib/shared/format';
import { logEvent } from '$lib/server/observability';

export const GET: RequestHandler = async ({ url }) => {
	const query = url.searchParams.get('query');
	const translation = url.searchParams.get('translation');
	const osis = query ? parseQuery(query) : null;
	const verse = url.searchParams.get('verse');
	const errorHeaders = { 'Cache-Control': 'no-store' };
	if (
		!osis ||
		!isBibleTranslation(translation) ||
		(verse !== null && (!/^[1-9]\d*$/.test(verse) || Number(verse) > osis.numVerses))
	) {
		return json(
			{
				code: 'INVALID_VERSE_LOOKUP',
				message: 'A valid Bible reference and translation are required.'
			},
			{ status: 400, headers: errorHeaders }
		);
	}

	try {
		if (verse !== null) osis.selectedVerse = Number(verse);
		const { verses, expiresAt, fallbackTranslation } = await getVerses(
			osis,
			translation,
			verse !== null
		);
		const maxAge = Math.floor((expiresAt - Date.now()) / 1_000);
		return json(
			{ verses, numVerses: verses.length, fallbackTranslation },
			{ headers: maxAge > 0 ? { 'Cache-Control': `public, max-age=${maxAge}` } : errorHeaders }
		);
	} catch (error) {
		if (!(error instanceof BibleProviderError)) throw error;
		logEvent('warn', 'bible.provider_unavailable', {
			translation,
			upstreamStatus: error.upstreamStatus,
			retryAfter: error.retryAfter
		});
		if (error instanceof BibleEditionUnavailableError) {
			return json(
				{ code: 'BIBLE_EDITION_UNAVAILABLE', message: error.message },
				{ status: 503, headers: errorHeaders }
			);
		}
		return json(
			{
				code: 'BIBLE_PROVIDER_UNAVAILABLE',
				message: 'Verse text is temporarily unavailable for this translation.'
			},
			{
				status: 503,
				headers: error.retryAfter
					? { ...errorHeaders, 'Retry-After': String(error.retryAfter) }
					: errorHeaders
			}
		);
	}
};
