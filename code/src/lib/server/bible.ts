import { YVP_APP_KEY, API_BIBLE_APP_KEY } from '$env/static/private';

import { getUSFMReferences, type OSISReference } from '$lib/shared/format';
import {
	BibleEditionUnavailableError,
	BibleProviderError,
	createBibleHttpClient
} from './bibleHttp';
import { getOpenBibleChapter, isOpenBibleTranslation } from './openBible';
import { cleanT4TVerse } from './t4tText';

import YVTranslationsMap from '../shared/YVTranslations.json' with { type: 'json' };
import APIBibleTranslationsMap from '../shared/APIBibleTranslations.json' with { type: 'json' };
import type OpenBibleTranslations from '../shared/OpenBibleTranslations.json';

export type BibleTranslation =
	| keyof typeof YVTranslationsMap
	| keyof typeof APIBibleTranslationsMap
	| keyof typeof OpenBibleTranslations;

export { BibleEditionUnavailableError, BibleProviderError } from './bibleHttp';

type VerseResult = { verses: Verse[]; expiresAt: number; fallbackTranslation?: BibleTranslation };

const readYouVersion = createBibleHttpClient((data: unknown) => {
	if (
		!data ||
		typeof data !== 'object' ||
		!('content' in data) ||
		typeof data.content !== 'string' ||
		!('id' in data) ||
		typeof data.id !== 'string'
	) {
		throw new Error('Invalid passage');
	}
	return { id: data.id, content: data.content };
});

const readApiBible = createBibleHttpClient((payload: unknown) => {
	if (
		!payload ||
		typeof payload !== 'object' ||
		!('data' in payload) ||
		!payload.data ||
		typeof payload.data !== 'object' ||
		!('content' in payload.data) ||
		!Array.isArray(payload.data.content)
	) {
		throw new Error('Invalid passage');
	}
	return payload.data.content;
}, true);

const apiBibleHeaders = { 'api-key': API_BIBLE_APP_KEY, Accept: 'application/json' };

export function isBibleTranslation(value: string | null): value is BibleTranslation {
	return (
		value !== null &&
		(Object.hasOwn(YVTranslationsMap, value) ||
			Object.hasOwn(APIBibleTranslationsMap, value) ||
			isOpenBibleTranslation(value))
	);
}

export type Verse = {
	id?: number;
	text: string;
	verseReference?: string;
};

/**
 * Fetches verses for a biblical reference.
 *
 * @param {OSISReference} osis - The parsed biblical reference.
 * @param {BibleTranslation} translation - A key from `YVTranslationsMap` or `APIBibleTranslationsMap` specifying the
 *   target translation to query.
 * @returns The verse data and its HTTP cache expiry.
 * @throws {Error} May throw if the underlying YouVersion API calls fail (network, auth, or API errors).
 *
 */
export async function getVerses(
	osis: OSISReference,
	translation: BibleTranslation,
	preview = false
): Promise<VerseResult> {
	if (translation === 'NIV' || translation === 'AMP') {
		return selectVerses(await queryAPIBible(osis, translation), osis, preview);
	}
	if (isOpenBibleTranslation(translation)) {
		return selectVerses(await getOpenBibleChapter(osis, translation), osis, preview);
	}

	let apiBibleTranslation = translation;
	if (Object.hasOwn(YVTranslationsMap, translation)) {
		try {
			return await queryYVP(osis, translation, preview);
		} catch (error) {
			if (!(error instanceof BibleProviderError)) throw error;
			if (!Object.hasOwn(APIBibleTranslationsMap, translation)) {
				if (error.upstreamStatus !== 429) throw error;
				apiBibleTranslation = 'NKJV';
			}
		}
	}

	const result = selectVerses(await queryAPIBible(osis, apiBibleTranslation), osis, preview);
	// A temporary substitute must not be cached as the original translation.
	return apiBibleTranslation === translation
		? result
		: { ...result, expiresAt: 0, fallbackTranslation: apiBibleTranslation };
}

function selectVerses(result: VerseResult, osis: OSISReference, preview: boolean): VerseResult {
	return preview
		? { ...result, verses: result.verses.filter(({ id }) => id === osis.selectedVerse) }
		: result;
}

async function queryYVP(
	osis: OSISReference,
	translation: BibleTranslation,
	preview: boolean
): Promise<VerseResult> {
	const bibleId = YVTranslationsMap[translation as keyof typeof YVTranslationsMap];
	const chapter = getUSFMReferences(osis);
	const references = preview ? [chapter[osis.selectedVerse - 1]] : chapter;
	const verses: Verse[] = [];
	const failures: Record<string, number> = {};
	let expiresAt = Infinity;
	let rateLimit: BibleProviderError | undefined;

	// Fetch in batches so a 429 stops a cold chapter before it queues the rest of its verses.
	for (let offset = 0; offset < references.length; offset += 6) {
		const batch = references.slice(offset, offset + 6);
		const responses = await Promise.allSettled(
			batch.map((reference) =>
				readYouVersion(
					`https://api.youversion.com/v1/bibles/${bibleId}/passages/${reference}?format=text`,
					{ 'X-YVP-App-Key': YVP_APP_KEY, Accept: 'application/json' }
				)
			)
		);

		for (const response of responses) {
			if (response.status === 'fulfilled') {
				const { data, expiresAt: verseExpiry } = response.value;
				const id = Number.parseInt(data.id.split('.')[2], 10);
				if (Number.isInteger(id) && data.content.trim()) {
					verses.push({ id, text: data.content });
					expiresAt = Math.min(expiresAt, verseExpiry);
				} else {
					expiresAt = 0;
				}
			} else {
				const error = response.reason;
				const status = error instanceof BibleProviderError ? error.upstreamStatus : null;
				const key = status === null ? 'no-status' : String(status);
				failures[key] = (failures[key] ?? 0) + 1;
				expiresAt = 0;
				if (status === 429) rateLimit = error;
			}
		}
		if (rateLimit) break;
	}

	if (Object.keys(failures).length || !verses.length) {
		console.warn('YouVersion passage lookup incomplete', {
			translation,
			book: osis.book,
			chapter: osis.chapter,
			failedByStatus: failures,
			retryAfter: rateLimit?.retryAfter,
			usableVerses: verses.length
		});
	}

	if (rateLimit) throw rateLimit;
	if (!verses.length && !(preview && failures['404'])) {
		throw new BibleProviderError('No usable verses from YouVersion');
	}
	return { verses, expiresAt: verses.length ? expiresAt : 0 };
}

/**
 * Queries the API.Bible service to fetch verses for a biblical reference.
 *
 * @param {OSISReference} osis - An OSIS-formatted biblical reference containing book, chapter, verse count, and selected verse
 * @param {BibleTranslation} translation - A key from `APIBibleTranslationsMap` specifying the API.Bible translation ID to query
 * @returns {Promise<Verse[]>} Resolves to an array of `Verse` objects containing verse numbers (1-based) and processed text content
 * @throws {Error} May throw if the API.Bible request fails (network errors, authentication issues, invalid verse range, or API errors)
 *
 * @example
 * const osis = { book: "JHN", chapter: 3, numVerses: 36, selectedVerse: 15 };
 * const verses = await queryAPIBible(osis, "t_web2ed1nt_tb");
 * // => [{ id: 1, text: "..." }, { id: 2, text: "..." }, ...]
 */
async function queryAPIBible(osis: OSISReference, translation: BibleTranslation) {
	const verseReferences = getUSFMReferences(osis);
	const verseRange = `${verseReferences[0]}-${verseReferences[osis.numVerses - 1]}`;

	// make request to API
	const queryParams =
		'content-type=json&include-notes=false&include-titles=false' +
		'&include-chapter-numbers=false&include-verse-numbers=false' +
		'&include-verse-spans=false&use-org-id=false';
	const verseTextMap = Object.fromEntries(verseReferences.map((key) => [key, '']));
	let expiresAt: number;
	let upstreamStatus: number | null = null;
	try {
		const bibleId = APIBibleTranslationsMap[translation as keyof typeof APIBibleTranslationsMap];
		const requestUrl = `https://rest.api.bible/v1/bibles/${bibleId}/passages/${verseRange}?${queryParams}`;
		const result = await readApiBible(requestUrl, apiBibleHeaders);
		upstreamStatus = 200;
		expiresAt = result.expiresAt;
		for (const verseObject of result.data) {
			processVerseObject(verseObject, verseTextMap);
		}
	} catch (error) {
		const providerError =
			error instanceof BibleProviderError
				? error
				: new BibleProviderError('Invalid API.Bible passage', upstreamStatus);
		console.warn('API.Bible passage lookup failed', {
			translation,
			book: osis.book,
			chapter: osis.chapter,
			reason: providerError.message,
			upstreamStatus: providerError.upstreamStatus,
			retryAfter: providerError.retryAfter
		});
		if (translation === 'AMP' && providerError.upstreamStatus === 403) {
			throw new BibleEditionUnavailableError(
				'AMP is not enabled for this app in API.Bible.',
				providerError.upstreamStatus
			);
		}
		throw providerError;
	}

	const verses: Verse[] = Array.from({ length: verseReferences.length }, (_, i) => ({
		id: parseInt(verseReferences[i].split('.')[2]),
		text:
			translation === 'T4T'
				? cleanT4TVerse(verseTextMap[verseReferences[i]])
				: verseTextMap[verseReferences[i]].trim()
	})).filter((v) => v.text);

	return { verses, expiresAt: verses.length ? expiresAt : 0 };
}

type VerseInfo = {
	attrs?: {
		verseId?: string;
	};
	text: string;
};

type TagVerseItem = {
	type: 'tag';
	items: VerseInfo[];
	text: string;
};

type TextVerseItem = { type?: 'text' } & VerseInfo;
type VerseItem = TagVerseItem | TextVerseItem;

/**
 * Processes a single verse object from the API.Bible response and updates the verse text map.
 *
 * @param {Record<string, VerseItem[]>} verseObj - A verse object from the API.Bible response containing items with verse data
 * @param {Record<string, string>} verseTextMap - An object mapping USFM verse references to their text content. Updated in-place.
 * @returns {void}
 *
 * @example
 * const verseTextMap = { "GEN.1.1": "" };
 * const verseObj = { items: [{ type: "tag", items: [...] }] };
 * processVerseObject(verseObj, verseTextMap);
 * // verseTextMap["GEN.1.1"] is now populated with processed verse text
 *
 */
function processVerseObject(
	verseObj: { items: VerseItem[] },
	verseTextMap: Record<string, string>
) {
	verseObj.items.forEach((item) => {
		const verseId = item.type === 'tag' ? item.items[0]?.attrs?.verseId : item.attrs?.verseId;
		// API.Bible includes standalone formatting text that is not attached to a verse.
		if (!verseId || !Object.hasOwn(verseTextMap, verseId)) return;

		if (item.type === 'tag') {
			// tags must be handled differently since they're stored individually

			// concatenate all subItem texts as-is
			item.items.forEach((subItem: VerseItem) => {
				verseTextMap[verseId] = (verseTextMap[verseId] || '') + subItem.text;
			});

			// insert newline before any capitalized word (except at start)
			verseTextMap[verseId] = verseTextMap[verseId]!.replace(/([^\n])([A-Z])/g, '$1\n$2').trim();

			verseTextMap[verseId] = verseTextMap[verseId]
				.replace(/\n/g, ' ') // replace all newline characters (\n) with a single space
				.replace(/\s+/g, ' ') // collapse multiple consecutive whitespace characters (spaces, tabs, etc.) into a single space
				.replace(/\s+,/g, ',') // remove any whitespace **before a comma**, leaving just the comma
				.trim();
		} else {
			const lastChar = verseTextMap[verseId][verseTextMap[verseId].length - 1];

			let text = verseTextMap[verseId] + (lastChar === ' ' ? '' : ' ') + item.text; // verify the last added phrase ends with a space
			text = text.replace(/\s+,/g, ','); // remove spaces before commas
			verseTextMap[verseId] = text;
		}
	});
}
