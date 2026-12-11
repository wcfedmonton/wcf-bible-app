import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openEditor } from '../fixtures/editor';

test('deleting one saved copy leaves the other copy after reload', async ({ page }) => {
	const { readSets } = await openEditor(page);
	const reference = 'John 3:16';
	await page.route('**/api/verses?*', (route) =>
		route.fulfill({ json: { verses: [{ id: 16, text: 'Duplicate verse fixture' }], numVerses: 1 } })
	);
	const field = page.getByRole('textbox');
	await field.fill(reference);
	await field.press('Enter');

	const add = page.getByRole('button', { name: 'Add', exact: true });
	const copies = page.locator('.grid').filter({ hasText: `${reference} (NIV)` });
	await add.click();
	await expect(copies).toHaveCount(1);
	await add.click();
	await expect(copies).toHaveCount(2);

	const storedCopies = (await readSets())[0].verses.filter(
		(verse) => verse.verseReference === reference
	);
	expect(storedCopies).toHaveLength(2);
	expect(storedCopies[1].orderId).not.toBe(storedCopies[0].orderId);

	await copies.first().getByRole('button', { name: 'verse set action' }).last().click();
	await expect(copies).toHaveCount(1);
	await page.reload();
	await expect(copies).toHaveCount(1);
	const remaining = (await readSets())[0].verses.filter(
		(verse) => verse.verseReference === reference
	);
	expect(remaining.map((verse) => verse.orderId)).toEqual([storedCopies[1].orderId]);
});

function knownRegression() {
	test.fail(
		process.env.PERSISTENCE_STRICT !== '1',
		'Known verse-set persistence regression from TEST_PLAN.md'
	);
}

test('verse-set gateway failures return an error and a request ID', async ({ page, request }) => {
	await openEditor(page, { failCreateWith: 500 });
	const response = await page.request.post('/api/sets', {
		data: { item: { id: randomUUID(), name: 'Failed set' } }
	});
	expect(response.status()).toBe(500);
	expect(response.headers()['x-request-id']).toMatch(/^[a-f\d-]{36}$/);

	const userId = randomUUID();
	const fixture = await request.post(`/__test/gateway/fixture/${userId}`, {
		data: { sets: [], failRead: true }
	});
	expect(fixture.ok()).toBe(true);
	const failedRead = await page.request.get(`/api/users/${userId}/sets`, {
		headers: { Accept: 'application/json' }
	});
	expect(failedRead.status()).toBe(502);
	expect(await failedRead.json()).toEqual({ message: 'Verse sets are temporarily unavailable.' });
	expect(failedRead.headers()['x-request-id']).toMatch(/^[a-f\d-]{36}$/);
});

test('a successful set creation persists across reload (SET-01)', async ({ page }) => {
	const { readSets } = await openEditor(page);
	const saved = page.waitForResponse(
		(response) => response.url().endsWith('/api/sets') && response.request().method() === 'POST'
	);
	await page.getByRole('button', { name: 'New Set' }).click();
	expect((await saved).status()).toBe(201);
	expect((await readSets()).map((set) => set.name)).toContain('Untitled');
	await page.reload();
	await expect(page.getByText('Untitled', { exact: true }).first()).toBeVisible();
});

for (const failCreateWith of [400, 401, 403, 409, 500, 503]) {
	test(`an upstream ${failCreateWith} cannot turn into a successful create (SET-03)`, async ({
		page
	}) => {
		const { seed, readSets } = await openEditor(page, { failCreateWith });
		const saved = page.waitForResponse(
			(response) => response.url().endsWith('/api/sets') && response.request().method() === 'POST'
		);
		await page.getByRole('button', { name: 'New Set' }).click();
		const response = await saved;
		const storedSets = await readSets();
		expect(storedSets).toEqual([seed]);

		knownRegression();
		expect.soft(response.ok(), 'the proxy must preserve failure').toBe(false);
		await expect.soft(page.getByText('Untitled', { exact: true }).first()).toBeHidden();
		await expect.soft(page.getByRole('alert').filter({ hasText: /\S/ })).toBeVisible();
	});
}

for (const failVerseWriteAt of [undefined, 2]) {
	const title = failVerseWriteAt
		? 'recovers after a rejected second reorder write'
		: 'reorders sparse IDs without dropping a verse';
	test(`${title} (SET-02/03)`, async ({ page }) => {
		const { seed, readSets } = await openEditor(page, { failVerseWriteAt });
		const middleVerse = page.locator('.grid').filter({ hasText: 'John 3:3 (NIV)' });
		expect((await readSets())[0]).toEqual(seed);
		const writes: number[] = [];
		page.on('response', (response) => {
			if (
				response.url().endsWith(`/api/sets/${seed.id}/verses`) &&
				response.request().method() === 'POST'
			) {
				writes.push(response.status());
			}
		});
		// The three row buttons currently share an aria-label. The first moves the verse up.
		await middleVerse.getByRole('button', { name: 'verse set action' }).first().click();
		await expect.poll(() => writes.length).toBeGreaterThan(0);

		knownRegression();
		if (failVerseWriteAt) {
			await expect.soft(page.getByRole('alert').filter({ hasText: /\S/ })).toBeVisible();
		}
		const originalOrder = seed.verses.map((verse) => verse.verseReference);
		const newOrder = [originalOrder[1], originalOrder[0], originalOrder[2]];
		await expect
			.poll(async () => {
				const [stored] = await readSets();
				const actualOrder = stored.verses.map((verse) => verse.verseReference);
				return {
					consistent:
						JSON.stringify(actualOrder) === JSON.stringify(newOrder) ||
						(Boolean(failVerseWriteAt) &&
							JSON.stringify(actualOrder) === JSON.stringify(originalOrder)),
					uniqueIds: new Set(stored.verses.map((verse) => verse.orderId)).size
				};
			})
			.toEqual({ consistent: true, uniqueIds: 3 });
		await page.reload();
		for (const reference of originalOrder) {
			await expect(page.getByText(`${reference} (NIV)`, { exact: true })).toBeVisible();
		}
	});
}
