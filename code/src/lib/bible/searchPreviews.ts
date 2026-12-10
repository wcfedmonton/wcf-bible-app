import { parseQuery } from '$lib/shared/format';
import { fetchChapterVerses, TranslationUnavailableError } from './chapterServices';
import { VerseSearchUnavailableError } from './suggestionUtils';

export async function loadSearchPreviews(
	references: string[],
	translation: string,
	signal: AbortSignal
) {
	const previewSignal = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
	const previews = await Promise.allSettled(
		references.map(async (reference) => {
			const osis = parseQuery(reference);
			if (!osis) return;

			const preview = await fetchChapterVerses(
				osis,
				translation,
				fetch,
				previewSignal,
				osis.selectedVerse
			);
			let verse = preview.verses.find(({ id }) => id === osis.selectedVerse);
			let fallbackTranslation = preview.fallbackTranslation;
			if (!verse && !osis.verseProvided) {
				const chapter = await fetchChapterVerses(osis, translation, fetch, previewSignal);
				verse = chapter.verses[0];
				fallbackTranslation = chapter.fallbackTranslation;
			}
			if (verse?.text) return { reference, text: verse.text, fallbackTranslation };
		})
	);
	signal.throwIfAborted();

	const results = previews.flatMap((preview) =>
		preview.status === 'fulfilled' && preview.value ? [preview.value] : []
	);
	if (!results.length) {
		const failed = previews.find((preview) => preview.status === 'rejected');
		if (failed) throw failed.reason;
	}
	return results;
}

export type SearchPreview = Awaited<ReturnType<typeof loadSearchPreviews>>[number];

export function searchErrorMessage(error: unknown, translation: string) {
	if (
		error instanceof TranslationUnavailableError ||
		error instanceof VerseSearchUnavailableError
	) {
		return error.message;
	}
	if (error instanceof Error && error.name === 'TimeoutError') {
		return 'Loading verse previews took too long. Try again.';
	}
	return `Verse previews are temporarily unavailable for ${translation}. Try again.`;
}
