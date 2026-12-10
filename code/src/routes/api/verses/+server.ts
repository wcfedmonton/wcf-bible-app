import { getVerses, isBibleTranslation } from '$lib/server/bible';
import { parseQuery } from '$lib/shared/format';

export async function GET({ url }): Promise<Response> {
	const query = url.searchParams.get('query');
	const translation = url.searchParams.get('translation');
	const reference = query ? parseQuery(query) : null;
	if (!query || !reference || !isBibleTranslation(translation)) {
		return Response.json(
			{ message: 'A valid Bible reference and translation are required.' },
			{ status: 400 }
		);
	}

	try {
		const verses = await getVerses(query, translation);
		return Response.json(
			{ verses, numVerses: verses.length },
			{
				headers: {
					'Cache-Control':
						verses.length === reference.numVerses ? 'public, max-age=2592000' : 'no-store'
				}
			}
		);
	} catch {
		return Response.json(
			{ message: 'The Bible provider is unavailable. Try again.' },
			{ status: 502 }
		);
	}
}
