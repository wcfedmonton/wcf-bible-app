import { expect, test } from '@playwright/test';

const query = '/api/verses?query=John.3&translation=';

function knownRegression() {
	test.fail(
		process.env.PROVIDER_STRICT !== '1',
		'Known Bible-provider regression from TEST_PLAN.md'
	);
}

test('routes NIV and NKJV directly to API.Bible (BIBLE-03)', async ({ request }) => {
	const niv = await request.get(query + 'NIV', {
		headers: { cookie: 'fixture-bible=unavailable' }
	});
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

test('uses the AMP Bible ID directly with an empty catalog (BIBLE-03)', async ({ request }) => {
	const response = await request.get(query + 'AMP&verse=1', {
		headers: { cookie: 'fixture-bible=unavailable' }
	});
	expect(response.ok()).toBe(true);
	expect(await response.json()).toEqual({
		verses: [{ id: 1, text: 'Fixture AMP verse' }],
		numVerses: 1
	});
});

test('previews AMP John 3:16 before selecting a result (BIBLE-03)', async ({ page }) => {
	await page.goto('/');
	await expect(page.locator('html')).toHaveAttribute('data-test-hydrated', 'true', {
		timeout: 20_000
	});
	await page.getByRole('button', { name: 'NIV', exact: true }).click();
	await page.getByRole('button', { name: 'AMP', exact: true }).click();
	await expect(page.getByRole('button', { name: 'AMP', exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Search by verse or phrase...' }).click();
	await page.getByRole('searchbox').fill('John 3:16');
	const dialog = page.getByRole('dialog');
	await expect(dialog.getByRole('button', { name: 'John 3:16' })).toBeVisible();
	await expect(dialog.getByText('Fixture AMP John 3:16', { exact: true })).toBeVisible();
});

test('explains missing AMP access and lets the reader search another edition (BIBLE-03)', async ({
	page,
	request,
	baseURL
}) => {
	const message = 'AMP is not enabled for this app in API.Bible.';
	const response = await request.get(query + 'AMP&verse=1', {
		headers: { cookie: 'fixture-bible=amp-unlicensed' }
	});
	expect(response.status()).toBe(503);
	expect(response.headers()['cache-control']).toBe('no-store');
	expect(await response.json()).toEqual({ code: 'BIBLE_EDITION_UNAVAILABLE', message });

	await page
		.context()
		.addCookies([{ name: 'fixture-bible', value: 'niv-and-amp-unavailable', url: baseURL! }]);
	await page.goto('/');
	await expect(page.locator('html')).toHaveAttribute('data-test-hydrated', 'true', {
		timeout: 20_000
	});
	const picker = page.getByLabel('Search translation');
	const search = page.getByRole('button', { name: 'Search by verse or phrase...' });
	await picker.selectOption('AMP');
	await search.click();
	await page.getByRole('searchbox').fill('John 3:1');
	const dialog = page.getByRole('dialog');
	await expect(dialog.getByRole('alert')).toHaveText(message);
	await page.getByRole('searchbox').press('Escape');
	await picker.selectOption('NKJV');
	await search.click();
	await page.getByRole('searchbox').fill('John 3:1');
	await expect(dialog.getByRole('button', { name: 'John 3:1' })).toBeVisible();
});

test('uses a labeled API.Bible fallback during the YouVersion cooldown (RATE-LIMIT)', async ({
	page,
	request,
	baseURL
}) => {
	test.skip(
		process.env.BIBLE_RATE_LIMIT_TEST !== '1',
		'Run in isolation because provider cooldown is shared.'
	);

	const headers = { cookie: 'fixture-bible=rate-limited' };
	const alternateEdition = await request.get(query + 'EASY&verse=1', { headers });
	expect(alternateEdition.ok()).toBe(true);
	expect(alternateEdition.headers()['cache-control']).toBe('no-store');
	expect(await alternateEdition.json()).toMatchObject({
		fallbackTranslation: 'NKJV',
		verses: [{ id: 1, text: 'Fixture API.Bible verse' }]
	});

	await page
		.context()
		.addCookies([{ name: 'fixture-bible', value: 'rate-limited', url: baseURL! }]);
	await page.goto('/');
	await expect(page.locator('html')).toHaveAttribute('data-test-hydrated', 'true', {
		timeout: 20_000
	});
	await expect(page.getByRole('heading', { name: 'John 1:1', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'NIV', exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Search by verse or phrase...' }).click();
	const result = page.getByRole('dialog').getByRole('button', { name: 'John 3:1' });
	await page.getByRole('searchbox').fill('John 3:1');
	await expect(result).toContainText('Initial fixture verse JHN.3.1');
	await result.click();
	await expect(page.getByRole('heading', { name: 'John 3:1', exact: true })).toBeVisible();
});

test('keeps verse numbers after a partial YouVersion failure (BIBLE-03)', async ({ request }) => {
	const response = await request.get(query + 'NASB', {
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

for (const [edition, providerId] of Object.entries({
	BSB: 'BSB',
	GNV: 'eng_gnv',
	ASV: 'eng_asv',
	FBV: 'eng_fbv',
	LSV: 'eng_lsv',
	WMB: 'eng_wmb'
})) {
	test(`routes ${edition} to AO Lab and keeps its verse numbering (BIBLE-03)`, async ({
		request
	}) => {
		const response = await request.get(query + edition);
		expect(response.ok()).toBe(true);
		expect(await response.json()).toEqual({
			verses: [
				{ id: 1, text: `AO Lab ${providerId}` },
				{ id: 3, text: 'Third verse' }
			],
			numVerses: 2
		});
	});
}

test('uses Midvash for CPDV and when AO Lab is unavailable (BIBLE-03)', async ({ request }) => {
	for (const [edition, id] of [
		['CPDV', 'cpdv'],
		['GNV', 'geneva1599']
	]) {
		const response = await request.get(query + edition + '&verse=1', {
			headers: { cookie: 'fixture-bible=ao-unavailable' }
		});
		expect(response.ok()).toBe(true);
		expect(await response.json()).toEqual({
			verses: [{ id: 1, text: `Midvash ${id}` }],
			numVerses: 1
		});
	}
});

test('rejects unexpected editions from both open providers (BIBLE-03)', async ({ request }) => {
	const response = await request.get(query + 'GNV', {
		headers: { cookie: 'fixture-bible=wrong-edition' }
	});
	expect(response.status()).toBe(503);
	expect(response.headers()['cache-control']).toBe('no-store');
});

test('returns a structured error when API.Bible has not enabled NIV (BIBLE-03)', async ({
	request
}) => {
	const response = await request.get(query + 'NIV', {
		headers: { cookie: 'fixture-bible=niv-unavailable' }
	});
	expect(response.status()).toBe(503);
	expect(response.headers()['cache-control']).toBe('no-store');
	expect(await response.json()).toMatchObject({
		code: 'BIBLE_PROVIDER_UNAVAILABLE',
		message: expect.any(String)
	});
});

test('returns a structured error when API.Bible declines the request (BIBLE-03)', async ({
	request
}) => {
	const response = await request.get(query + 'NLT');
	expect(response.status()).toBe(503);
	expect(response.headers()['cache-control']).toBe('no-store');
	expect(await response.json()).toMatchObject({ code: 'BIBLE_PROVIDER_UNAVAILABLE' });
});

test('does not let a stalled passage hold the whole chapter (SEARCH-03)', async ({ request }) => {
	const start = Date.now();
	const response = await request.get(query + 'NASB', {
		headers: { cookie: 'fixture-bible=slow-one' }
	});
	expect(Date.now() - start).toBeLessThan(6_500);
	expect([200, 502, 503, 504]).toContain(response.status());
});

test('reuses a cacheable chapter even when YouVersion is unavailable (BIBLE-03)', async ({
	request
}) => {
	const chapter = '/api/verses?query=John.5&translation=NASB';
	const warmed = await request.get(chapter, { headers: { cookie: 'fixture-bible=cacheable' } });
	expect(warmed.ok()).toBe(true);
	expect(warmed.headers()['cache-control']).toMatch(/^public, max-age=\d+$/);

	const hit = await request.get(chapter, { headers: { cookie: 'fixture-bible=unavailable' } });
	expect(hit.ok()).toBe(true);
	expect(await hit.json()).toEqual(await warmed.json());

	const preview = await request.get(chapter + '&verse=2', {
		headers: { cookie: 'fixture-bible=unavailable' }
	});
	expect(await preview.json()).toEqual({
		verses: [{ id: 2, text: 'Initial fixture verse JHN.5.2' }],
		numVerses: 1
	});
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
	await expect(page.locator('html')).toHaveAttribute('data-test-hydrated', 'true', {
		timeout: 20_000
	});
	await page.getByRole('button', { name: 'NIV', exact: true }).click();
	await expect(page.getByRole('button', { name: 'CPDV', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: /^(NIrV|EASY|TPT|NLT|NASB)$/ })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'AMP', exact: true })).toBeVisible();
	await page.reload();
	await expect(chapter).toBeVisible();
});

test('keeps the home shell available after an initial provider outage (PRESENT-01)', async ({
	page,
	baseURL
}) => {
	await page
		.context()
		.addCookies([{ name: 'fixture-bible', value: 'niv-unavailable', url: baseURL! }]);
	const response = await page.goto('/');
	expect(response?.ok()).toBe(true);
	await expect(page.locator('html')).toHaveAttribute('data-test-hydrated', 'true', {
		timeout: 20_000
	});
	const unavailable = page
		.getByRole('alert')
		.filter({ hasText: 'The opening verse is unavailable' });
	await expect(unavailable).toBeVisible();
	await expect(page.getByRole('option', { name: /^(NIrV|EASY|TPT|NLT|NASB)$/ })).toHaveCount(0);
	await page.getByLabel('Search translation').selectOption('NKJV');
	await page.getByRole('button', { name: 'Search by verse or phrase...' }).click();
	const dialog = page.getByRole('dialog');
	await expect(dialog.getByLabel('Translation')).toHaveText('NKJV');
	await dialog.getByRole('searchbox').fill('John 3:1');
	const result = dialog.getByRole('button', { name: 'John 3:1' });
	await expect(result).toContainText('Fixture API.Bible verse');
	await result.click();
	await expect(dialog).toBeHidden();
	await expect(unavailable).toBeHidden();
	await expect(page.getByRole('heading', { name: 'John 3:1' })).toBeVisible();
});
