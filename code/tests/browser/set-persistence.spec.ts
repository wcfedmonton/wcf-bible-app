import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import type { VerseSet } from '../../src/lib/utils';

async function openEditor(
	page: Page,
	options: { failCreateWith?: number; failVerseWriteAt?: number } = {}
) {
	const user = randomUUID();
	const setId = randomUUID();
	const seed = {
		id: setId,
		name: 'Persistence fixture set',
		lastEdited: 'Dec 10, 2026',
		verses: [1, 3, 4].map((id) => ({
			orderId: id,
			verseSetId: setId,
			verseReference: `John 3:${id}`,
			text: `Synthetic body ${id}`,
			translation: 'NIV'
		}))
	};
	const response = await page.request.post(`/__test/gateway/fixture/${user}`, {
		data: { ...options, sets: [seed] }
	});
	expect(response.ok()).toBe(true);

	const claims = Buffer.from(JSON.stringify({ sub: user })).toString('base64');
	const cookies = {
		idToken: `fixture.${claims}.fixture`,
		accessToken: 'fixture',
		refreshToken: 'fixture'
	};
	await page.context().addCookies(
		Object.entries(cookies).map(([name, value]) => ({
			name,
			value,
			url: test.info().project.use.baseURL!
		}))
	);
	await page.goto('/verse-sets', { waitUntil: 'domcontentloaded' });
	await expect(page.locator('html')).toHaveAttribute('data-test-hydrated', 'true', {
		timeout: 20_000
	});

	async function readSets(): Promise<VerseSet[]> {
		const read = await page.request.get(`/api/users/${user}/sets`);
		expect(read.ok()).toBe(true);
		return read.json();
	}

	return { seed, readSets };
}

function knownRegression() {
	test.fail(
		process.env.PERSISTENCE_STRICT !== '1',
		'Known verse-set persistence regression from TEST_PLAN.md'
	);
}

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
