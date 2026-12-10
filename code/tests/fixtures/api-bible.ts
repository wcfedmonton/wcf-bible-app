const apiBibleOrigin = 'https://rest.api.bible';
const supportedIds = new Set(['63097d2a0a2f7db3-01', '06125adad2d5898a-01']);

export function installApiBibleFixture() {
	const originalFetch = globalThis.fetch;

	globalThis.fetch = async (input, init) => {
		const url = URL.parse(input instanceof Request ? input.url : String(input));
		if (url?.origin !== apiBibleOrigin) return originalFetch(input, init);

		const [, , , bible, , range] = url.pathname.split('/');
		if (!supportedIds.has(bible)) {
			return Response.json({ message: 'No matching edition in fixture' }, { status: 404 });
		}

		const verseId = range.split('-')[0];
		return Response.json({
			data: {
				content: [
					{
						items: [
							{ type: 'tag', items: [{ attrs: { verseId }, text: 'Fixture' }] },
							{ attrs: { verseId }, text: 'API.Bible verse' }
						]
					}
				]
			}
		});
	};

	return () => {
		globalThis.fetch = originalFetch;
	};
}
