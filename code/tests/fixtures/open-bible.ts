export function installOpenBibleFixture(getMode: () => string | undefined) {
	const originalFetch = globalThis.fetch;
	globalThis.fetch = async (input, init) => {
		const url = URL.parse(input instanceof Request ? input.url : String(input));
		if (url?.origin === 'https://bible.helloao.org') {
			const [, , edition, book, chapter] = url.pathname.split('/');
			if (getMode() === 'ao-unavailable') {
				return new Response(null, { status: 503 });
			}
			return Response.json({
				translation: { id: getMode() === 'wrong-edition' ? 'eng_asv' : edition },
				book: { id: book },
				chapter: {
					number: Number.parseInt(chapter, 10),
					content: [
						{ type: 'heading', text: 'A heading' },
						{ type: 'verse', number: 1, text: `AO Lab ${edition}` },
						{ type: 'verse', number: 3, text: 'Third verse' }
					]
				}
			});
		}
		if (url?.origin === 'https://api.midvash.com') {
			const [, , edition, book, chapter] = url.pathname.split('/');
			return Response.json({
				data: {
					version: getMode() === 'wrong-edition' ? 'bsb' : edition,
					book,
					chapter: Number(chapter),
					verse: 1,
					verses: [`Midvash ${edition}`, '', 'Third verse']
				}
			});
		}
		return originalFetch(input, init);
	};

	return () => {
		globalThis.fetch = originalFetch;
	};
}
