import { expect, test, type Page } from '@playwright/test';
import { openEditor } from '../fixtures/editor';

const control = (page: Page) => page.getByPlaceholder('Search by verse or phrase...');
const searchButton = (page: Page) =>
	page.getByRole('button', { name: 'Search by verse or phrase...' });
const heading = (page: Page, name: string) =>
	page.getByRole('heading', { level: 1, name, exact: true });

async function openHome(page: Page) {
	await page.goto('/', { waitUntil: 'domcontentloaded' });
	await expect(page.locator('html')).toHaveAttribute('data-test-hydrated', 'true', {
		timeout: 20_000
	});
}

test('late phrase suggestions cannot replace the current query (SEARCH-04)', async ({ page }) => {
	await openHome(page);
	await searchButton(page).click();
	let release!: () => void;
	const hold = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route('**/api/references?*', async (route) => {
		const query = new URL(route.request().url()).searchParams.get('query');
		if (query === 'old hint') {
			await hold;
			await route.fulfill({ json: { suggestions: ['Genesis 1:1'] } });
		} else {
			await route.fulfill({ json: { suggestions: ['John 3:16'] } });
		}
	});
	const isOld = (url: string) => new URL(url).searchParams.get('query') === 'old hint';
	const old = page.waitForRequest((request) => isOld(request.url()));
	try {
		await control(page).fill('old hint');
		await old;
		const cancelled = page.waitForEvent('requestfailed', (request) => isOld(request.url()));
		await control(page).fill('new hint');
		await expect(page.getByRole('button', { name: 'John 3:16', exact: true })).toBeVisible();
		await cancelled;
		release();

		await expect.soft(page.getByRole('button', { name: 'Genesis 1:1', exact: true })).toBeHidden();
		await expect.soft(page.getByRole('button', { name: 'John 3:16', exact: true })).toBeVisible();
		await expect(control(page)).toHaveValue('new hint');
	} finally {
		release();
	}
});

test('keyboard lookup respects Escape when dismissing suggestions (SEARCH-05)', async ({
	page
}) => {
	await openHome(page);
	await searchButton(page).click();
	await control(page).fill('John 3:16');
	const suggestion = page.getByRole('button', { name: 'John 3:16', exact: true });
	await expect(suggestion).toBeVisible();
	await control(page).press('ArrowDown');
	await control(page).press('Escape');

	await expect(page.getByRole('dialog')).toBeHidden();
	await expect(suggestion).toBeHidden();
	await expect(searchButton(page)).toBeFocused();
});

test('replacing editor results clears an unavailable slot (SEARCH-06)', async ({ page }) => {
	await openEditor(page);
	await page.route('**/api/references?*', (route) => {
		const query = new URL(route.request().url()).searchParams.get('query');
		const suggestions =
			query === 'first phrase' ? ['Luke 1:1', 'Acts 1:1'] : ['Exodus 1:1', 'Mark 1:1'];
		return route.fulfill({ json: { suggestions } });
	});
	await page.route('**/api/verses?*', (route) => {
		const query = new URL(route.request().url()).searchParams.get('query');
		const verses = query === 'Mark.1' ? [] : [{ id: 1, text: 'Synthetic lookup result' }];
		return route.fulfill({ json: { verses, numVerses: verses.length } });
	});
	const input = page.getByRole('textbox');
	await input.fill('first phrase');
	await input.press('Enter');
	const old = page.getByText('Acts 1:1 (NIV)', { exact: true });
	await expect(old).toBeVisible();
	await input.fill('second phrase');
	await input.press('Enter');
	await expect(page.getByText('Exodus 1:1 (NIV)', { exact: true })).toBeVisible();

	await expect(old).toBeHidden();
});

test('an empty chapter result preserves the active passage coherently (BIBLE-02)', async ({
	page
}) => {
	await openHome(page);
	await expect(heading(page, 'John 1:1')).toBeVisible();
	await page.route('**/api/verses?*', (route) =>
		route.fulfill({ json: { verses: [], numVerses: 0 } })
	);
	await searchButton(page).click();
	await control(page).fill('Genesis 1:1');
	await expect(page.getByText('No results found.', { exact: true })).toBeVisible();
	const dialog = page.getByRole('dialog');
	await expect(dialog.getByRole('button')).toHaveCount(1);
	await dialog.getByRole('button', { name: 'Close search' }).click();
	await expect(page.getByRole('dialog')).toBeHidden();
	await expect(searchButton(page)).not.toBeFocused();
	await expect(heading(page, 'John 1:1')).toBeVisible();
	await page.getByRole('button', { name: 'next', exact: true }).click();

	await expect.soft(heading(page, 'John 1:2')).toBeVisible();
	await expect(page.getByText('Initial fixture verse JHN.1.2')).toBeVisible();
});

test('previous and next buttons respect a sparse chapter’s actual verse IDs (PRESENT-02)', async ({
	page
}) => {
	await openHome(page);
	await page.route('**/api/verses?*', (route) =>
		route.fulfill({
			json: {
				verses: [
					{ id: 1, text: 'First fixture' },
					{ id: 4, text: 'Fourth fixture' }
				],
				numVerses: 2
			}
		})
	);
	await searchButton(page).click();
	await control(page).fill('John 3:1');
	await page.getByRole('button', { name: 'John 3:1', exact: true }).click();
	await expect(heading(page, 'John 3:1')).toBeVisible();
	const previous = page.getByRole('button', { name: 'previous', exact: true });
	const next = page.getByRole('button', { name: 'next', exact: true });
	await expect(previous).toBeDisabled();
	await next.click();
	await expect(heading(page, 'John 3:4')).toBeVisible();
	await expect(page.getByText('Fourth fixture')).toBeVisible();
	await expect(next).toBeDisabled();
	await previous.click();
	await expect(heading(page, 'John 3:1')).toBeVisible();
});

test('typing shortcuts do not change the displayed verse (PRESENT-02)', async ({ page }) => {
	await openHome(page);
	await expect(heading(page, 'John 1:1')).toBeVisible();
	await searchButton(page).click();
	await control(page).press('ArrowRight');
	await control(page).press('Escape');

	await expect(heading(page, 'John 1:1')).toBeVisible();
});

test('presents saved verses in order and leaves the set after a chapter search (PRESENT-03)', async ({
	page
}) => {
	const { seed } = await openEditor(page);
	await openHome(page);
	await page.getByRole('button', { name: 'Open panel' }).click();
	await page.getByRole('button', { name: seed.name, exact: true }).click();
	await expect(heading(page, 'John 3:1')).toBeVisible();
	await page.getByRole('button', { name: 'next', exact: true }).click();
	await expect(heading(page, 'John 3:3')).toBeVisible();
	await expect(page.getByText('Synthetic body 3')).toBeVisible();
	await page.getByRole('button', { name: 'next', exact: true }).click();
	await expect(heading(page, 'John 3:4')).toBeVisible();
	await expect(page.getByRole('button', { name: 'next', exact: true })).toBeDisabled();
	await searchButton(page).click();
	await control(page).fill('Genesis 1:1');
	await page.getByRole('button', { name: 'Genesis 1:1', exact: true }).click();
	await expect(heading(page, 'Genesis 1:1')).toBeVisible();
	await expect(page.getByText('Initial fixture verse GEN.1.1')).toBeVisible();
});

test('public lookup controls fit on a narrow viewport (UI-01)', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await openHome(page);
	await expect(searchButton(page)).toBeInViewport();
	await expect(page.getByRole('button', { name: 'Open panel' })).toBeInViewport();
	await searchButton(page).click();
	await expect(control(page)).toBeInViewport();
	await control(page).fill('Genesis 1:1');
	const suggestion = page.getByRole('button', { name: 'Genesis 1:1', exact: true });
	await expect(suggestion).toBeInViewport();
	await suggestion.click();
	await expect(heading(page, 'Genesis 1:1')).toBeInViewport();
});

test('search results drop down directly beneath the corner search bar', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await openHome(page);
	const trigger = searchButton(page);
	const triggerBounds = (await trigger.boundingBox())!;
	expect(triggerBounds.width).toBeCloseTo(331.2, 1);
	expect(triggerBounds.x + triggerBounds.width).toBeGreaterThan(1248);

	await trigger.click();
	const dialog = page.getByRole('dialog', { name: 'Verse search' });
	await expect(dialog).toBeVisible();
	await expect(dialog.getByLabel('Translation')).toHaveCount(0);
	const dialogBounds = (await dialog.boundingBox())!;
	expect(dialogBounds).toEqual(triggerBounds);
	await expect(control(page)).toBeFocused();
	await control(page).fill('Genesis 1:1');
	const results = dialog.getByRole('list');
	await expect(results.getByRole('button', { name: 'Genesis 1:1', exact: true })).toBeVisible();
	const resultsBounds = (await results.boundingBox())!;
	expect(resultsBounds.y).toBe(triggerBounds.y + triggerBounds.height);
});

test('clicking a search result does not refocus search during verse navigation', async ({
	page
}) => {
	await openHome(page);
	const trigger = searchButton(page);
	const dialog = page.getByRole('dialog', { name: 'Verse search' });
	const idleBorder = await trigger.evaluate((element) => getComputedStyle(element).borderTopColor);

	await trigger.click();
	await control(page).fill('Genesis 1:1');
	await dialog.getByRole('button', { name: 'Genesis 1:1', exact: true }).click();
	await expect(heading(page, 'Genesis 1:1')).toBeVisible();
	await expect(dialog).toBeHidden();
	await expect(trigger).not.toBeFocused();

	await page.getByRole('button', { name: 'next', exact: true }).click();
	await expect(heading(page, 'Genesis 1:2')).toBeVisible();
	await page.getByRole('button', { name: 'previous', exact: true }).click();
	await expect(heading(page, 'Genesis 1:1')).toBeVisible();
	await expect(dialog).toBeHidden();
	await expect(trigger).not.toBeFocused();
	await expect(trigger).toHaveCSS('border-top-color', idleBorder);

	await trigger.click();
	await control(page).fill('Genesis 1:1');
	await expect(dialog.getByRole('button', { name: 'Genesis 1:1', exact: true })).toBeVisible();
	await control(page).press('Enter');
	await expect(dialog).toBeHidden();
	await expect(trigger).toBeFocused();
});

test('the home search bar keeps a single border after pointer and keyboard dismissal', async ({
	page
}) => {
	await openHome(page);
	const trigger = searchButton(page);
	const dialog = page.getByRole('dialog', { name: 'Verse search' });
	const field = dialog.getByRole('searchbox');
	const frame = field.locator('..');
	const bounds = await trigger.boundingBox();
	const idleBorder = await trigger.evaluate((element) => getComputedStyle(element).borderTopColor);
	await expect(trigger).toHaveCSS('border-top-width', '1px');

	await trigger.click();
	await expect(field).toBeFocused();
	await expect(frame).toHaveCSS('border-top-width', '1px');
	await field.fill('Genesis 1:1');
	await page.mouse.click(4, 200);
	await expect(dialog).toBeHidden();
	await expect(trigger).not.toBeFocused();
	await expect(trigger).toHaveCSS('border-top-color', idleBorder);
	await expect(trigger).toHaveCSS('border-top-width', '1px');
	await expect(trigger).toHaveCSS('outline-style', 'none');
	expect(await trigger.boundingBox()).toEqual(bounds);

	await page.getByRole('button', { name: 'next', exact: true }).click();
	await expect(heading(page, 'John 1:2')).toBeVisible();
	await page.getByRole('button', { name: 'previous', exact: true }).click();
	await expect(heading(page, 'John 1:1')).toBeVisible();
	await expect(trigger).not.toBeFocused();
	await expect(trigger).toHaveCSS('border-top-color', idleBorder);

	await page.getByRole('button', { name: 'Open panel' }).focus();
	await page.keyboard.press('Tab');
	await expect(trigger).toBeFocused();
	await expect(trigger).toHaveCSS('border-top-color', 'rgb(224, 82, 80)');
	await expect(trigger).toHaveCSS('outline-style', 'none');
	await page.keyboard.press('Enter');
	await expect(field).toBeFocused();
	await expect(field).toHaveValue('');
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
	await expect(trigger).toBeFocused();
	await expect(trigger).toHaveCSS('border-top-width', '1px');
	await expect(trigger).toHaveCSS('outline-style', 'none');
	expect(await trigger.boundingBox()).toEqual(bounds);
});

test('editor searches survive outside clicks until the query is cleared (SEARCH-06)', async ({
	page
}) => {
	await openEditor(page);
	let complete!: () => void;
	const held = new Promise<void>((resolve) => {
		complete = resolve;
	});
	await page.route('**/api/verses?*', async (route) => {
		await held;
		await route.fulfill({
			json: { verses: [{ id: 16, text: 'Fixture search result' }], numVerses: 1 }
		});
	});

	const field = page.getByRole('textbox');
	const outside = page.getByText('CURRENT VERSES IN SET', { exact: true });
	const result = page.getByText('John 3:16 (NIV)', { exact: true });
	await field.fill('John 3:16');
	const requested = page.waitForRequest('**/api/verses?*');

	try {
		await field.press('Enter');
		await requested;
		await outside.click();
		await expect(field).toHaveValue('John 3:16');
	} finally {
		complete();
	}

	await expect(result).toBeVisible();
	await outside.click();
	await expect(field).toHaveValue('John 3:16');
	await expect(result).toBeVisible();
	await field.clear();
	await expect(result).toBeHidden();
});
