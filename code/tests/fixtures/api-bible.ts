const apiBibleOrigin = 'https://rest.api.bible';
const nivId = '78a9f6124f344018-01';
const supportedIds = new Set(['63097d2a0a2f7db3-01', '06125adad2d5898a-01']);

export function installApiBibleFixture(getMode: () => string | undefined) {
	const originalFetch = globalThis.fetch;

	globalThis.fetch = async (input, init) => {
		const url = URL.parse(input instanceof Request ? input.url : String(input));
		if (url?.origin !== apiBibleOrigin) return originalFetch(input, init);

		const [, , , bible, , range] = url.pathname.split('/');
		if (bible === nivId) {
			if (getMode() === 'niv-unavailable') {
				return Response.json({ message: 'NIV unavailable' }, { status: 403 });
			}
			const [start, end] = range.split('-');
			const chapter = start.split('.').slice(0, 2).join('.');
			const count = Number(end.split('.').at(-1));
			const payload = {
				data: {
					content: [
						{
							items: Array.from({ length: count }, (_, index) => {
								const verseId = `${chapter}.${index + 1}`;
								return { attrs: { verseId }, text: `Initial fixture verse ${verseId}` };
							})
						}
					]
				}
			};
			return Response.json(payload, { headers: { 'Cache-Control': 'no-store' } });
		}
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
