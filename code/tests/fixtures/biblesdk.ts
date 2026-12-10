export async function getSearchResults(query: string) {
	const verse = { book: 'JHN', chapter: 3, verse: 16 };

	switch (decodeURIComponent(query)) {
		case 'fixture phrase + punctuation?':
			return [verse];
		case 'fixture unknown book':
			return [verse, { book: 'UNKNOWN', chapter: 1, verse: 1 }];
		case 'fixture unavailable':
			throw new Error('Fixture phrase provider is unavailable');
		default:
			return [];
	}
}
