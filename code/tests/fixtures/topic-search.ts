export function installTopicSearchFixture() {
	const originalFetch = globalThis.fetch;
	globalThis.fetch = async (input, init) => {
		const url = URL.parse(input instanceof Request ? input.url : String(input));
		if (url?.origin !== 'https://api.biblesdk.com') return originalFetch(input, init);

		const verse = { book: 'JHN', chapter: 3, verse: 16 };
		switch (url.searchParams.get('query')) {
			case 'fixture phrase + punctuation?':
				return Response.json({ matches: [verse] });
			case 'fixture unknown book':
				return Response.json({ matches: [verse, { book: 'UNKNOWN', chapter: 1, verse: 1 }] });
			case 'fixture unavailable':
			case 'comfort when grieving':
				return Response.json({}, { status: 503 });
			default:
				return Response.json({ matches: [] });
		}
	};
	return () => {
		globalThis.fetch = originalFetch;
	};
}
