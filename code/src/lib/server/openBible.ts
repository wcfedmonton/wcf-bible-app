import { z } from 'zod';
import bookNames from '$lib/shared/OSIS.json';
import usfm from '$lib/shared/USFM.json';
import type { OSISReference } from '$lib/shared/format';
import translations from '$lib/shared/OpenBibleTranslations.json';
import { BibleProviderError, createBibleHttpClient } from './bibleHttp';
import { logEvent } from './observability';

const aoChapter = z.object({
	translation: z.object({ id: z.string() }),
	book: z.object({ id: z.string() }),
	chapter: z.object({
		number: z.number(),
		content: z.array(
			z.object({ type: z.string(), number: z.number().optional(), text: z.string().optional() })
		)
	})
});

const midvashChapter = z.object({
	data: z.object({
		version: z.string(),
		book: z.string(),
		chapter: z.number(),
		verse: z.literal(1),
		verses: z.array(z.string())
	})
});

const readAoLab = createBibleHttpClient((payload, url) => {
	const [, , edition, book, chapter] = new URL(url).pathname.split('/');
	const data = aoChapter.parse(payload);
	if (
		data.translation.id !== edition ||
		data.book.id !== book ||
		data.chapter.number !== Number.parseInt(chapter, 10)
	) {
		throw new Error('AO Lab returned a different edition or chapter');
	}
	return data.chapter.content.flatMap((entry) =>
		entry.type === 'verse' && entry.number && entry.text?.trim()
			? [{ id: entry.number, text: entry.text }]
			: []
	);
});

const readMidvash = createBibleHttpClient((payload, url) => {
	const [, , edition, book, chapter] = new URL(url).pathname.split('/');
	const { data } = midvashChapter.parse(payload);
	if (data.version !== edition || data.book !== book || data.chapter !== Number(chapter)) {
		throw new Error('Midvash returned a different edition or chapter');
	}
	return data.verses.flatMap((text, index) => (text.trim() ? [{ id: index + 1, text }] : []));
});

export function isOpenBibleTranslation(
	translation: string
): translation is keyof typeof translations {
	return Object.hasOwn(translations, translation);
}

export async function getOpenBibleChapter(
	osis: OSISReference,
	translation: keyof typeof translations
) {
	const { aoLab, midvash } = translations[translation];
	const name = bookNames[osis.book] as keyof typeof usfm;
	const headers = { Accept: 'application/json' };
	if (aoLab) {
		const book = usfm[name];
		try {
			const { data: verses, expiresAt } = await readAoLab(
				`https://bible.helloao.org/api/${aoLab}/${book}/${osis.chapter}.simple.json`,
				headers
			);
			if (verses.length) return { verses, expiresAt };
		} catch (error) {
			if (!(error instanceof BibleProviderError)) throw error;
			logEvent('warn', 'ao_lab.chapter.failed', {
				translation,
				book,
				chapter: osis.chapter,
				upstreamStatus: error.upstreamStatus
			});
		}
	}

	const book = osis.book === 'Song' ? 'song-of-solomon' : name.toLowerCase().replaceAll(' ', '-');
	const { data: verses, expiresAt } = await readMidvash(
		`https://api.midvash.com/v1/${midvash}/${book}/${osis.chapter}`,
		headers
	);
	if (!verses.length) throw new BibleProviderError('Midvash returned no verses');
	return { verses, expiresAt };
}
