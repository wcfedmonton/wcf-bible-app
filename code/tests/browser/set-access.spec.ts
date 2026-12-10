import { expect, test } from '@playwright/test';
import { openEditor } from '../fixtures/editor';

function knownRegression() {
	test.fail(process.env.ACCESS_STRICT !== '1', 'Known set access regression from TEST_PLAN.md');
}

test('an owner can list the sets in their session (SET-04)', async ({ page }) => {
	const { seed, readSets } = await openEditor(page, { enforceAccess: true });
	expect(await readSets()).toEqual([seed]);
});

test('an unsigned request receives a denied status without changing the sets (SET-04)', async ({
	page,
	request
}) => {
	const { seed, user, readSets } = await openEditor(page, { enforceAccess: true });
	const response = await request.get(`/api/users/${user}/sets`);
	expect(await readSets()).toEqual([seed]);

	knownRegression();
	expect([401, 403]).toContain(response.status());
});

test('a second signed-in session cannot mutate a set it does not own (SET-04)', async ({
	browser,
	page,
	baseURL
}) => {
	const owner = await openEditor(page, { enforceAccess: true });
	const otherContext = await browser.newContext({ baseURL });
	try {
		const otherPage = await otherContext.newPage();
		const other = await openEditor(otherPage, { enforceAccess: true });
		const response = await otherPage.request.post(`/api/sets/${owner.seed.id}/verses`, {
			data: {
				item: { ...owner.seed.verses[0], text: 'Unauthorized synthetic update' },
				tableName: 'Verses'
			}
		});

		expect(await owner.readSets()).toEqual([owner.seed]);
		expect(await other.readSets()).toEqual([other.seed]);
		knownRegression();
		expect([403, 404]).toContain(response.status());
	} finally {
		await otherContext.close();
	}
});

test('a route and body set ID mismatch is rejected before a write (SET-04)', async ({ page }) => {
	const { seed, readSets } = await openEditor(page, { enforceAccess: true });
	const response = await page.request.post('/api/sets/other-fixture-id/verses', {
		data: { item: { ...seed.verses[0], text: 'Mismatched synthetic update' }, tableName: 'Verses' }
	});

	knownRegression();
	expect.soft([400, 404, 409, 422]).toContain(response.status());
	expect(await readSets()).toEqual([seed]);
});

test('unfinished email export cannot appear actionable (UI-02)', async ({ page }) => {
	await openEditor(page);
	await page.getByRole('button', { name: 'Export', exact: true }).click();
	await expect(page.getByRole('button', { name: /Send by Email/ })).toBeVisible();
	const send = page.getByRole('button', { name: 'Send', exact: true });
	await expect(send).toBeDisabled();
	await page.getByRole('textbox').last().fill('fixture@example.test');

	knownRegression();
	await expect(send).toBeDisabled();
});
