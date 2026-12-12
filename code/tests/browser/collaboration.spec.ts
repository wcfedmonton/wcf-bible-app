import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { openEditor } from '../fixtures/editor';

test.skip(
	process.env.PLAYWRIGHT_COLLABORATION !== '1',
	'Requires the local collaboration fixture.'
);

function references(page: Page) {
	return page.locator('p').filter({ hasText: /^John 3:(1|3|4|16) \(NIV\)$/ });
}

test('two editors recover a shared draft and the owner publishes it exactly once', async ({
	page,
	browser,
	baseURL
}) => {
	test.setTimeout(100_000);
	const directory = await mkdtemp(join(tmpdir(), 'wcf-sync-'));
	let service: ChildProcess | undefined;
	const port = Number(new URL(baseURL!).port) + 1;
	async function start() {
		service = spawn(process.execPath, ['--import', 'tsx', 'scripts/local-collaboration.ts'], {
			env: {
				...process.env,
				COLLABORATION_LOCAL_PORT: String(port),
				COLLABORATION_LOCAL_DB: join(directory, 'drafts.sqlite'),
				COLLABORATION_LOCAL_ORIGIN: baseURL,
				COLLABORATION_LOCAL_SECRET: 'local-browser-fixture'
			},
			stdio: ['ignore', 'ignore', 'inherit']
		});
		await expect
			.poll(
				async () => {
					const response = await page.request
						.get(`http://127.0.0.1:${port}/drafts`, {
							headers: {
								Authorization: 'Bearer local-browser-fixture',
								'X-Local-Draft-Owner': 'startup'
							}
						})
						.catch(() => undefined);
					return response?.status();
				},
				{ timeout: 20_000 }
			)
			.toBe(200);
	}
	async function stop() {
		if (!service || service.exitCode !== null || service.signalCode !== null) return;
		const exited = once(service, 'exit');
		service.kill();
		await exited;
	}
	const otherContext = await browser.newContext({ baseURL });
	try {
		await start();
		const { readSets, user } = await openEditor(page, {
			email: 'owner@example.com',
			emailVerified: false
		});
		const readDrafts = async () => {
			const response = await page.request.get(`http://127.0.0.1:${port}/drafts`, {
				headers: { Authorization: 'Bearer local-browser-fixture', 'X-Local-Draft-Owner': user }
			});
			expect(response.ok()).toBe(true);
			return response.json();
		};
		const other = await otherContext.newPage();
		await openEditor(other, { email: 'editor@example.com', emailVerified: true });
		await page.getByRole('button', { name: 'Share', exact: true }).click();
		await page.getByLabel('Email address').fill(' EDITOR@EXAMPLE.COM ');
		await page.getByRole('button', { name: 'Add editor', exact: true }).click();
		await expect(page.getByRole('status')).toContainText('1 editing');
		await expect(references(page)).toHaveText([
			'John 3:1 (NIV)',
			'John 3:3 (NIV)',
			'John 3:4 (NIV)'
		]);
		const createdAt = (await readDrafts())[0].lastEdited;
		await other.goto('/verse-sets');
		await expect(other.locator('html')).toHaveAttribute('data-test-hydrated', 'true');
		await other.getByRole('button', { name: /Persistence fixture set.*Shared draft/ }).click();
		await expect(page.getByRole('status')).toContainText('2 editing');
		await expect(other.getByRole('status')).toContainText('2 editing');
		const [{ id }] = await readDrafts();
		const origin = { Origin: baseURL! };
		expect(
			(await other.request.delete(`/api/local-drafts/${id}`, { headers: origin })).status()
		).toBe(403);
		expect(
			(
				await other.request.delete(`/api/local-drafts/${id}/access`, {
					headers: origin,
					data: { email: 'editor@example.com' }
				})
			).status()
		).toBe(403);
		await other.getByRole('button', { name: 'Share', exact: true }).click();
		await expect(other.getByText('owner@example.com', { exact: true })).toBeVisible();
		await expect(other.getByText('editor@example.com', { exact: true })).toBeVisible();
		await expect(other.getByRole('button', { name: 'Add editor' })).toHaveCount(0);
		await other.getByRole('button', { name: 'Close menu' }).click();

		await page.getByRole('button', { name: 'verse set action', exact: true }).nth(1).click();
		await expect(references(other)).toHaveText([
			'John 3:3 (NIV)',
			'John 3:1 (NIV)',
			'John 3:4 (NIV)'
		]);
		await other.getByRole('button', { name: 'verse set action', exact: true }).nth(8).click();
		await expect(references(page)).toHaveText(['John 3:3 (NIV)', 'John 3:1 (NIV)']);
		const lookup = other.getByRole('textbox');
		await lookup.fill('John 3:16');
		await lookup.press('Enter');
		await other.getByRole('button', { name: 'Add', exact: true }).first().click();
		await expect(references(page)).toHaveText([
			'John 3:3 (NIV)',
			'John 3:1 (NIV)',
			'John 3:16 (NIV)'
		]);

		const draftRow = page.getByRole('button', { name: /Persistence fixture set.*Shared draft/ });
		await draftRow.getByRole('button', { name: 'show more options' }).click();
		await page.getByRole('button', { name: 'Rename', exact: true }).click();
		const rename = page.locator('input[maxlength="30"]');
		await rename.fill('Sunday draft');
		await rename.press('Enter');
		await expect(other.getByRole('button', { name: /Sunday draft.*Shared draft/ })).toBeVisible();
		expect((await readSets())[0].verses.map(({ orderId }) => orderId)).toEqual([1, 3, 4]);

		await expect.poll(async () => (await readDrafts())[0]?.name).toBe('Sunday draft');
		expect((await readDrafts())[0].lastEdited).not.toBe(createdAt);
		await expect
			.poll(() =>
				other.evaluate(async () => {
					const cached = await caches.match('/verse-sets?offline-shell=1');
					return Boolean(cached && navigator.serviceWorker.controller);
				})
			)
			.toBe(true);
		await otherContext.setOffline(true);
		await other.reload();
		await expect(other.getByRole('status')).toContainText('Offline');
		await expect(references(other)).toHaveText([
			'John 3:3 (NIV)',
			'John 3:1 (NIV)',
			'John 3:16 (NIV)'
		]);
		await other.getByRole('button', { name: 'verse set action', exact: true }).nth(1).click();
		await expect(other.getByRole('status')).toContainText('Edits saved on this device');
		await other.reload();
		await expect(references(other)).toHaveText([
			'John 3:1 (NIV)',
			'John 3:3 (NIV)',
			'John 3:16 (NIV)'
		]);
		await otherContext.setOffline(false);
		await expect(references(page)).toHaveText([
			'John 3:1 (NIV)',
			'John 3:3 (NIV)',
			'John 3:16 (NIV)'
		]);
		await expect(other.getByRole('status')).toContainText('2 editing');
		await other.close();
		await page.goto('about:blank');
		await stop();
		await start();
		const fresh = await otherContext.newPage();
		await fresh.goto('/verse-sets');
		await expect(fresh.locator('html')).toHaveAttribute('data-test-hydrated', 'true');
		await fresh.getByRole('button', { name: /Sunday draft.*Shared draft/ }).click();
		await expect(fresh.getByRole('status')).toContainText('1 editing');
		await expect(references(fresh)).toHaveText([
			'John 3:1 (NIV)',
			'John 3:3 (NIV)',
			'John 3:16 (NIV)'
		]);
		await page.goto('/verse-sets');
		await expect(page.locator('html')).toHaveAttribute('data-test-hydrated', 'true');
		await page.getByRole('button', { name: /Sunday draft.*Shared draft/ }).click();
		await expect(page.getByRole('status')).toContainText('2 editing');
		const publishUrl = `/api/local-drafts/${id}/publish`;
		expect(
			(
				await fresh.request.post(publishUrl, {
					headers: origin,
					data: { key: crypto.randomUUID() }
				})
			).status()
		).toBe(403);

		const shared = page.getByRole('button', { name: /Sunday draft.*Shared draft/ });
		await shared.getByRole('button', { name: 'show more options' }).click();
		await page.getByRole('button', { name: 'Publish set', exact: true }).click();
		await page.route(
			`**${publishUrl}`,
			async (route) => {
				const result = await route.fetch();
				expect(result.ok()).toBe(true);
				await route.abort();
			},
			{ times: 1 }
		);
		await page.getByRole('button', { name: 'Publish set', exact: true }).click();
		await expect(page.getByRole('alert')).toBeVisible();
		await page.getByRole('button', { name: 'Publish set', exact: true }).click();
		await expect(page.getByRole('button', { name: /Sunday draft 3 verses/ })).toBeVisible();
		const saved = (await readSets()).filter((set) => set.name === 'Sunday draft');
		expect(saved).toHaveLength(1);
		expect(saved[0].verses.map((verse) => [verse.verseReference, verse.translation])).toEqual([
			['John 3:1', 'NIV'],
			['John 3:3', 'NIV'],
			['John 3:16', 'NIV']
		]);
		expect(
			(
				await fresh.request.delete(`/api/sets/${saved[0].id}`, {
					headers: origin,
					data: { item: { id: saved[0].id } }
				})
			).status()
		).toBe(403);

		const presentation = await page.context().newPage();
		await presentation.goto('/');
		await expect(presentation.locator('html')).toHaveAttribute('data-test-hydrated', 'true');
		await presentation.getByRole('button', { name: 'Open panel' }).click();
		await presentation.getByRole('button', { name: 'Sunday draft', exact: true }).click();
		await expect(presentation.getByText('John 3:1', { exact: true })).toBeVisible();
		await presentation.getByRole('button', { name: 'next', exact: true }).click();
		await expect(presentation.getByText('John 3:3', { exact: true })).toBeVisible();
		await presentation.close();

		await shared.click();
		await expect(page.getByRole('status')).toContainText('2 editing');
		await page.getByRole('button', { name: 'Share', exact: true }).click();
		await expect(page.getByText('owner@example.com', { exact: true })).toBeVisible();
		await page.getByRole('button', { name: 'Remove editor@example.com' }).click();
		await expect(fresh.getByText('Shared draft', { exact: true })).toHaveCount(0);
		await expect(page.getByText('Editor removed.', { exact: true })).toHaveCount(0);
		expect((await fresh.request.get(`/api/local-drafts/${id}/ticket`)).status()).toBe(403);
		await page.getByRole('button', { name: 'Close menu' }).click();

		await shared.getByRole('button', { name: 'show more options' }).click();
		await page.getByRole('button', { name: 'Delete', exact: true }).click();
		await page.getByRole('button', { name: 'Delete set', exact: true }).click();
		await expect(shared).toHaveCount(0);
		expect(await readDrafts()).toHaveLength(0);
		expect(await readSets()).toHaveLength(2);
		const removeSnapshot = await page.request.delete(`/api/sets/${saved[0].id}`, {
			headers: origin,
			data: { item: { id: saved[0].id } }
		});
		expect(removeSnapshot.ok()).toBe(true);
		expect(await readSets()).toHaveLength(1);
	} finally {
		await otherContext.close();
		await stop();
		await rm(directory, { recursive: true, force: true });
	}
});
