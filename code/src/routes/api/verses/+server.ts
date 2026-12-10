import { json, type RequestHandler } from '@sveltejs/kit';
import { BibleProviderError, getVerses, isBibleTranslation } from '$lib/server/bible';
import { parseQuery } from '$lib/shared/format';

export const GET: RequestHandler = async ({ url }) => {
	const query = url.searchParams.get('query');
	const translation = url.searchParams.get('translation');
	const errorHeaders = { 'Cache-Control': 'no-store' };
	if (!query || !parseQuery(query) || !isBibleTranslation(translation)) {
		return json(
			{
				code: 'INVALID_VERSE_LOOKUP',
				message: 'A valid Bible reference and translation are required.'
			},
			{ status: 400, headers: errorHeaders }
		);
	}

	try {
		const verses = await getVerses(query, translation);
		return json(
			{ verses, numVerses: verses.length },
			{ headers: { 'Cache-Control': `public, max-age=${3600 * 24 * 30}` } }
		);
	} catch (error) {
		if (!(error instanceof BibleProviderError)) throw error;
		return json(
			{
				code: 'BIBLE_PROVIDER_UNAVAILABLE',
				message: 'Verse text is temporarily unavailable for this translation.'
			},
			{ status: 503, headers: errorHeaders }
		);
	}
};
