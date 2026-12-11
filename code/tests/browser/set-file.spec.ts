import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { openEditor } from '../fixtures/editor';

const importedName = 'Round trip fixture';
const imported = {
	name: importedName,
	verses: [
		{ orderId: 1, verseReference: 'John 3:1', translation: 'NIV' },
		{ orderId: 3, verseReference: 'Genesis 1:1', translation: 'NIV' }
	]
};

const fileBuffer = (content: string) => ({
	name: 'fixture.json',
	mimeType: 'application/json',
	buffer: Buffer.from(content)
});

async function openImport(page: Page) {
	await page.getByRole('button', { name: 'Import Set', exact: true }).click();
	return {
		file: page.locator('input[type=file]'),
		submit: page.getByRole('button', { name: 'Import', exact: true })
	};
}

test('exports portable fields and previews the exact downloaded file (FILE-01)', async ({
	page
}) => {
	const { seed } = await openEditor(page);
	await page.getByRole('button', { name: 'Export', exact: true }).click();
	await page.getByRole('button', { name: /Download Locally/ }).click();
	const downloaded = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download', exact: true }).click();
	const file = await downloaded;
	expect(file.suggestedFilename()).toBe('persistence-fixture-set.json');
	const contents = await readFile((await file.path())!, 'utf8');
	const expected = {
		name: seed.name,
		verses: seed.verses.map(({ orderId, verseReference, translation }) => ({
			orderId,
			verseReference,
			translation
		}))
	};
	expect(JSON.parse(contents)).toEqual(expected);

	await page.reload();
	await expect(page.locator('html')).toHaveAttribute('data-test-hydrated', 'true', {
		timeout: 20_000
	});
	const { file: input, submit } = await openImport(page);
	await input.setInputFiles(fileBuffer(contents));
	await expect(submit).toBeEnabled();
	for (const [index, { verseReference, translation }] of expected.verses.entries()) {
		await expect(
			page.getByText(`${index + 1}. ${verseReference} (${translation})`, { exact: true })
		).toBeVisible();
	}
});

test('rejects invalid JSON and retries with a dropped file (FILE-02)', async ({ page }) => {
	await openEditor(page);
	const { file, submit } = await openImport(page);
	await file.setInputFiles(fileBuffer('{'));
	await expect(page.getByText('File could not be read', { exact: true })).toBeVisible();
	await expect(submit).toBeDisabled();

	const dataTransfer = await page.evaluateHandle((json) => {
		const transfer = new DataTransfer();
		transfer.items.add(new File([json], 'fixture.json', { type: 'application/json' }));
		return transfer;
	}, JSON.stringify(imported));
	await page.getByRole('button').filter({ hasText: 'Drop your file here' }).dispatchEvent('drop', {
		dataTransfer
	});
	await expect(page.getByText(importedName, { exact: true })).toBeVisible();
	await expect(submit).toBeEnabled();
});

test('preserves the edition code NIrV when resolving imported verses (FILE-02)', async ({
	page
}) => {
	await openEditor(page);
	const { file, submit } = await openImport(page);
	const lookup = page.waitForRequest((request) => request.url().includes('/api/verses?'));
	await file.setInputFiles(
		fileBuffer(
			JSON.stringify({
				name: imported.name,
				verses: [{ ...imported.verses[0], translation: 'NIrV' }]
			})
		)
	);

	const request = await lookup;
	expect.soft(new URL(request.url()).searchParams.get('translation')).toBe('NIrV');
	await expect.soft(submit).toBeEnabled();
});

test('shows a file error when a verse lookup rejects and allows retry (FILE-03)', async ({
	page
}) => {
	const { seed, readSets } = await openEditor(page);
	const { file, submit } = await openImport(page);
	await page.route('**/api/verses?*', (route) => route.abort('failed'), { times: 1 });
	const firstFailure = page.waitForEvent('requestfailed', {
		predicate: (request) => request.url().includes('/api/verses?')
	});
	await file.setInputFiles(fileBuffer(JSON.stringify(imported)));
	await firstFailure;
	expect(await readSets()).toEqual([seed]);
	await expect.soft(page.getByText('File could not be read', { exact: true })).toBeVisible();
	await expect(submit).toBeDisabled();
	await file.setInputFiles([]);
	await file.setInputFiles(fileBuffer(JSON.stringify(imported)));
	await expect(submit).toBeEnabled();
});

test('a partial import does not present a complete save (FILE-03)', async ({ page }) => {
	const { readSets } = await openEditor(page, { failVerseWriteAt: 2 });
	const { file, submit } = await openImport(page);
	await file.setInputFiles(fileBuffer(JSON.stringify(imported)));
	await expect(submit).toBeEnabled();
	const writes: number[] = [];
	page.on('response', (response) => {
		if (
			/\/api\/sets\/[^/]+\/verses$/.test(response.url()) &&
			response.request().method() === 'POST'
		) {
			writes.push(response.status());
		}
	});
	await submit.click();
	await expect.poll(() => writes.length).toBe(2);
	expect
		.soft(
			writes.some((status) => status >= 400),
			'one write must report the rejection'
		)
		.toBe(true);
	await expect.soft(page.getByRole('alert').filter({ hasText: /\S/ })).toBeVisible();
	const persisted = (await readSets()).filter((set) => set.name === importedName);
	expect(persisted).toEqual([]);
});

test('saves every verse in a valid import before closing the preview (FILE-01)', async ({
	page
}) => {
	const { readSets } = await openEditor(page);
	const legacy = {
		...imported,
		verses: [{ ...imported.verses[0], orderId: 0 }, imported.verses[1]]
	};
	const { file, submit } = await openImport(page);
	await file.setInputFiles(fileBuffer(JSON.stringify(legacy)));
	await expect(submit).toBeEnabled();
	await submit.click();
	await expect(submit).toBeHidden();
	const [saved] = (await readSets()).filter((set) => set.name === importedName);
	expect(
		saved.verses.map(({ orderId, verseReference, translation }) => ({
			orderId,
			verseReference,
			translation
		}))
	).toEqual(legacy.verses);
});
