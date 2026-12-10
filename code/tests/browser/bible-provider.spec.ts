import { expect, test } from '@playwright/test';

const query = '/api/verses?query=John.3&translation=';

function knownRegression() {
	test.fail(
		process.env.PROVIDER_STRICT !== '1',
		'Known Bible-provider regression from TEST_PLAN.md'
	);
}

test('routes NIV and NKJV to their respective providers (BIBLE-03)', async ({ request }) => {
	const niv = await request.get(query + 'NIV');
	const nkjv = await request.get(query + 'NKJV');

	expect(niv.ok()).toBe(true);
	expect(nkjv.ok()).toBe(true);
	expect(await niv.json()).toMatchObject({
		verses: expect.arrayContaining([{ id: 1, text: 'Initial fixture verse JHN.3.1' }]),
		numVerses: 36
	});
	expect(await nkjv.json()).toEqual({
		verses: [{ id: 1, text: 'Fixture API.Bible verse' }],
		numVerses: 1
	});
});

test('keeps verse numbers after a partial YouVersion failure (BIBLE-03)', async ({ request }) => {
	const response = await request.get(query + 'NIV', {
		headers: { cookie: 'fixture-bible=missing-one' }
	});
	expect(response.ok()).toBe(true);
	const { verses, numVerses } = await response.json();
	expect(numVerses).toBe(35);
	expect(verses.slice(0, 2)).toEqual([
		{ id: 1, text: 'Initial fixture verse JHN.3.1' },
		{ id: 3, text: 'Initial fixture verse JHN.3.3' }
	]);
});

test('uses the corresponding API.Bible edition after a total YouVersion failure (BIBLE-03)', async ({
	request
}) => {
	const response = await request.get(query + 'ASV', {
		headers: { cookie: 'fixture-bible=unavailable' }
	});
	expect(response.ok()).toBe(true);
	expect(await response.json()).toEqual({
		verses: [{ id: 1, text: 'Fixture API.Bible verse' }],
		numVerses: 1
	});
});

test('returns a structured provider error when NIV has no fallback edition (BIBLE-03)', async ({
	request
}) => {
	const response = await request.get(query + 'NIV', {
		headers: { cookie: 'fixture-bible=unavailable' }
	});
	expect(response.status()).toBe(503);
	expect(response.headers()['cache-control']).toBe('no-store');
	expect(await response.json()).toMatchObject({
		code: 'BIBLE_PROVIDER_UNAVAILABLE',
		message: expect.any(String)
	});
});

test('returns a structured error when API.Bible declines the request', async ({ request }) => {
	const response = await request.get(query + 'NLT');
	expect(response.status()).toBe(503);
	expect(response.headers()['cache-control']).toBe('no-store');
	expect(await response.json()).toMatchObject({ code: 'BIBLE_PROVIDER_UNAVAILABLE' });
});

test('does not let a stalled passage hold the whole chapter (SEARCH-03)', async ({ request }) => {
	const start = Date.now();
	const response = await request.get(query + 'NIV', {
		headers: { cookie: 'fixture-bible=slow-one' }
	});
	knownRegression();
	expect(Date.now() - start).toBeLessThan(5_000);
	expect([200, 502, 503, 504]).toContain(response.status());
});

for (const parameters of [
	'translation=NIV',
	'query=not-a-reference&translation=NIV',
	'query=John.3',
	'query=John.3&translation=unknown'
]) {
	test(`rejects invalid verse lookup parameters ${parameters} (BIBLE-04)`, async ({ request }) => {
		const response = await request.get(`/api/verses?${parameters}`);
		expect.soft(response.status()).toBe(400);
		expect.soft(response.headers()['content-type']).toContain('application/json');
		expect.soft(response.headers()['cache-control'] ?? '').not.toContain('public');
	});
}

test('returns suggestions for encoded phrases and empty suggestions for blank input (BIBLE-04)', async ({
	request
}) => {
	const encoded = new URLSearchParams({ query: 'fixture phrase + punctuation?' });
	expect(await (await request.get(`/api/references?${encoded}`)).json()).toEqual({
		suggestions: ['John 3:16']
	});
	expect(await (await request.get('/api/references?query=')).json()).toEqual({ suggestions: [] });
});

test('retains a valid phrase result beside an unmapped book (BIBLE-04)', async ({ request }) => {
	const response = await request.get('/api/references?query=fixture%20unknown%20book');
	knownRegression();
	expect(await response.json()).toEqual({ suggestions: ['John 3:16'] });
});

test('reports a phrase provider outage distinctly from no matches (BIBLE-04)', async ({
	request
}) => {
	const response = await request.get('/api/references?query=fixture%20unavailable');
	knownRegression();
	expect(response.status()).toBeGreaterThanOrEqual(500);
});

test('loads and reloads the initial verse (PRESENT-01)', async ({ page }) => {
	await page.goto('/');
	const chapter = page.getByRole('heading', { name: 'John 1:1', exact: true });
	await expect(chapter).toBeVisible();
	await expect(page.getByRole('button', { name: 'NIV', exact: true })).toBeVisible();
	await page.reload();
	await expect(chapter).toBeVisible();
});

test('keeps the home shell available after an initial provider outage (PRESENT-01)', async ({
	page,
	baseURL
}) => {
	await page.context().addCookies([{ name: 'fixture-bible', value: 'unavailable', url: baseURL! }]);
	const response = await page.goto('/');
	expect(response?.ok()).toBe(true);
	const unavailable = page
		.getByRole('alert')
		.filter({ hasText: 'The opening verse is unavailable' });
	await expect(unavailable).toBeVisible();
	await page.getByLabel('Search translation').selectOption('NKJV');
	await page.getByRole('button', { name: 'Search by verse or phrase...' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('searchbox').fill('John 3:1');
	const result = dialog.getByRole('button', { name: 'John 3:1' });
	await expect(result).toContainText('Fixture API.Bible verse');
	await result.click();
	await expect(dialog).toBeHidden();
	await expect(unavailable).toBeHidden();
	await expect(page.getByRole('heading', { name: 'John 3:1' })).toBeVisible();
});
