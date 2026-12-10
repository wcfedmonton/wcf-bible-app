import { expect, test } from '@playwright/test';
import { openEditor } from '../fixtures/editor';

const phrase = 'For GOD so loved the world!';
const lookup = '**/api/verses?*';

test('phrase lookup ignores case and punctuation and finds close wording', async ({ request }) => {
	for (const [query, reference] of [
		[phrase, 'John 3:16'],
		['walk valley shadow death', 'Psalms 23:4'],
		['charity suffereth long', '1 Corinthians 13:4']
	]) {
		const response = await request.get('/api/references', {
			params: { query, translation: 'NIV' }
		});
		expect(response.ok()).toBe(true);
		const { suggestions } = await response.json();
		expect(suggestions[0]).toBe(reference);
		expect([...new Set(suggestions)]).toEqual(suggestions);
	}
});

test('home Enter opens the top phrase match', async ({ page }) => {
	await page.goto('/', { waitUntil: 'domcontentloaded' });
	await expect(page.locator('html')).toHaveAttribute('data-test-hydrated', 'true');
	await page.route(lookup, (route) =>
		route.fulfill({ json: { verses: [{ id: 16, text: 'Fixture verse' }] } })
	);

	await page.getByRole('button', { name: 'Search by verse or phrase...' }).click();
	const search = page.getByRole('searchbox');
	await search.fill(phrase);
	await expect(page.getByRole('button', { name: 'John 3:16', exact: true })).toBeVisible();
	await search.press('Enter');
	await expect(page.getByText('Fixture verse', { exact: true })).toBeVisible();
});

test('verse-set search uses the selected translation and shows phrase matches', async ({
	page
}) => {
	await openEditor(page);
	await page.route(lookup, (route) =>
		route.fulfill({ json: { verses: [{ id: 16, text: 'Fixture verse' }] } })
	);

	const request = page.waitForRequest(
		(request) => new URL(request.url()).pathname === '/api/references'
	);
	const search = page.getByRole('textbox');
	await search.fill(phrase);
	await search.press('Enter');
	expect(new URL((await request).url()).searchParams.get('translation')).toBe('NIV');
	await expect(page.getByText('John 3:16 (NIV)', { exact: true })).toBeVisible();
});
