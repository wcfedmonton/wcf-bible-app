import { expect, test, type Page } from '@playwright/test';

async function openSearchDialog(page: Page) {
	await page.goto('/', { waitUntil: 'domcontentloaded' });
	await expect(page.locator('html')).toHaveAttribute('data-test-hydrated', 'true', {
		timeout: 20_000
	});
	await page.getByRole('button', { name: 'Search by verse or phrase...' }).click();
	return page.getByRole('dialog');
}

test('shows the successful previews for “be still?” when one preview fails', async ({ page }) => {
	await page.route('**/api/verses?*', (route) => {
		const { searchParams } = new URL(route.request().url());
		return searchParams.has('verse') && searchParams.get('query') === 'Neh.8'
			? route.fulfill({ status: 503, json: { code: 'BIBLE_PROVIDER_UNAVAILABLE' } })
			: route.continue();
	});

	const dialog = await openSearchDialog(page);
	await dialog.getByRole('searchbox').fill('be still?');
	const result = dialog.getByRole('button', { name: 'Psalms 46:10', exact: true });
	await expect(result).toBeVisible();
	await expect(result).not.toContainText('→');
	await expect(dialog.getByRole('alert')).toHaveCount(0);
});

test('shows a neutral message for a successful search with no matches', async ({ page }) => {
	const dialog = await openSearchDialog(page);
	await dialog.getByRole('searchbox').fill('unmatched fixture wording');
	await expect(dialog.getByRole('status')).toHaveText('No results found.');
	await expect(dialog.getByRole('alert')).toHaveCount(0);
});

test('uses local word matches when topic search is unavailable', async ({ request }) => {
	const response = await request.get('/api/references', {
		params: { query: 'comfort when grieving', translation: 'NIV' }
	});
	expect(response.ok()).toBe(true);
	const { suggestions } = await response.json();
	expect(suggestions.length).toBeGreaterThan(0);
});

test('retries the same query after the preview service recovers', async ({ page }) => {
	const dialog = await openSearchDialog(page);
	await page.route(
		'**/api/verses?*',
		(route) => route.fulfill({ status: 503, json: { code: 'BIBLE_PROVIDER_UNAVAILABLE' } }),
		{ times: 1 }
	);
	await dialog.getByRole('searchbox').fill('for God so loved the world');
	await expect(dialog.getByRole('alert')).toHaveText(
		'Verse previews are temporarily unavailable for NIV. Try again.'
	);
	await dialog.getByRole('button', { name: 'Retry search' }).click();
	await expect(dialog.getByRole('button', { name: 'John 3:16', exact: true })).toBeVisible();
	await expect(dialog.getByRole('alert')).toHaveCount(0);
});
