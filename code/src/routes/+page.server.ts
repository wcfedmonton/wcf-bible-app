import type { VerseSet } from '$lib/utils.js';
import { fetchChapter } from '$lib/bible/chapterServices';
import type { BibleTranslation } from '$lib/server/bible.js';
import { parseQuery } from '$lib/shared/format';

export async function load({ fetch, cookies }) {
	const input = 'John 1:1';
	const translation: BibleTranslation = 'NIV';
	const data = (await fetchChapter({ input, translation, fetch }).catch(() => undefined)) ?? {
		osis: parseQuery(input)!,
		verseData: [],
		verseLimit: 0,
		verseReference: input,
		selectedVerseIndex: 0
	};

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
			initialVerse: { ...data, translation }
		};
	} else {
		return {
			authenticated: false,
			initialVerse: { ...data, translation }
		};
	}
}
