import type { VerseSet } from '$lib/utils.js';
import { fetchChapter } from '$lib/bible/chapterServices';
import type { BibleTranslation } from '$lib/server/bible.js';
import { parseQuery } from '$lib/shared/format';

export async function load({ fetch, cookies }) {
	const options = {
		input: 'John 1:1',
		verseLimit: 0,
		verseReference: '',
		verseData: [],
		selectedVerseIndex: 0,
		translation: 'NIV' as const,
		fetch
	};
	const data = await fetchChapter(options).catch(() => undefined);
	const initialVerse = {
		...(data ?? {
			osis: parseQuery('John 1:1')!,
			verseData: [],
			verseLimit: 0,
			verseReference: '',
			selectedVerseIndex: 0
		}),
		translation: 'NIV' as BibleTranslation
	};
	const initialVerseUnavailable = initialVerse.verseData.length === 0;

	if (cookies.get('idToken')) {
		const { name, sub: userId } = cookies.get('idToken')
			? JSON.parse(atob(cookies.get('idToken')!.split('.')[1]))
			: '';

		const res = await fetch(`api/users/${userId}/sets`);
		const sets: VerseSet[] = await res.json();

		return {
			name,
			sets,
			authenticated: true,
			initialVerse,
			initialVerseUnavailable
		};
	} else {
		return {
			authenticated: false,
			initialVerse,
			initialVerseUnavailable
		};
	}
}
