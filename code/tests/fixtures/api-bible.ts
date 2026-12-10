const apiBibleOrigin = 'https://rest.api.bible';
const nivId = '78a9f6124f344018-01';
const ampFixtureId = 'a81b73293d3080c9-01';
const supportedIds = new Set(['63097d2a0a2f7db3-01', '06125adad2d5898a-01', ampFixtureId]);

export function installApiBibleFixture(getMode: () => string | undefined) {
	const originalFetch = globalThis.fetch;

	globalThis.fetch = async (input, init) => {
		const url = URL.parse(input instanceof Request ? input.url : String(input));
		if (url?.origin !== apiBibleOrigin) return originalFetch(input, init);

		if (url.pathname === '/v1/bibles') return Response.json({ data: [] });

		const [, , , bible, , range] = url.pathname.split('/');
		if (
			bible === ampFixtureId &&
			(getMode() === 'amp-unlicensed' || getMode() === 'niv-and-amp-unavailable')
		) {
			return Response.json({ message: 'AMP unavailable' }, { status: 403 });
		}
		if (bible === nivId) {
			if (getMode() === 'niv-unavailable' || getMode() === 'niv-and-amp-unavailable') {
				return Response.json({ message: 'NIV unavailable' }, { status: 403 });
			}
			const [start, end] = range.split('-');
			const chapter = start.split('.').slice(0, 2).join('.');
			const count = Number(end.split('.').at(-1));
			const payload = {
				data: {
					content: [
						{
							items: [
								...(chapter.startsWith('PSA.') ? [{ type: 'text', text: ' ' }] : []),
								...Array.from({ length: count }, (_, index) => {
									const verseId = `${chapter}.${index + 1}`;
									return { attrs: { verseId }, text: `Initial fixture verse ${verseId}` };
								})
							]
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
		return Response.json(
			{
				data: {
					content: [
						{
							items: [
								{ type: 'tag', items: [{ attrs: { verseId }, text: 'Fixture' }] },
								{
									attrs: { verseId },
									text: bible === ampFixtureId ? 'AMP verse' : 'API.Bible verse'
								},
								...(bible === ampFixtureId && verseId === 'JHN.3.1'
									? [{ attrs: { verseId: 'JHN.3.16' }, text: 'Fixture AMP John 3:16' }]
									: [])
							]
						}
					]
				}
			},
			bible === ampFixtureId ? { headers: { 'Cache-Control': 'no-store' } } : undefined
		);
	};

	return () => {
		globalThis.fetch = originalFetch;
	};
}
