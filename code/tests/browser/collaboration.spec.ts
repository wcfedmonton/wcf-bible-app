import { expect, test, type Page } from '@playwright/test';
import { createHmac, randomUUID } from 'node:crypto';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import * as Y from 'yjs';
import { openEditor } from '../fixtures/editor';
import { collaborationService } from '../fixtures/collaboration-service';

test.skip(
	process.env.PLAYWRIGHT_COLLABORATION !== '1',
	'Requires the local collaboration fixture.'
);
test.describe.configure({ mode: 'default' });

function references(page: Page) {
	return page.locator('p').filter({ hasText: /^John 3:(1|3|4|16) \(NIV\)$/ });
}

test('editors recover from an outage and the owner can publish, back up and pause collaboration', async ({
	page,
	browser,
	baseURL
}) => {
	test.setTimeout(120_000);
	const service = await collaborationService(baseURL!, page.request);
	const otherContext = await browser.newContext({ baseURL });
	try {
		await service.start();
		const { readSets, user } = await openEditor(page, {
			email: 'owner@example.com',
			emailVerified: false
		});
		const readDrafts = async () => {
			const response = await page.request.get(`${service.url}/drafts`, {
				headers: { Authorization: `Bearer ${service.secret}`, 'X-Local-Draft-Owner': user }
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
		await service.stop();
		await service.start();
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

		await service.stageRestore();
		await service.start(false);
		await page.reload();
		await expect(page.locator('html')).toHaveAttribute('data-test-hydrated', 'true');
		await expect(page.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0);
		await expect(page.getByText('Shared draft', { exact: true })).toHaveCount(0);
		await expect(
			page.getByRole('button', { name: /Persistence fixture set 3 verses/ })
		).toBeVisible();
		expect((await page.request.get(`/api/local-drafts/${id}/ticket`)).status()).toBe(423);
		expect(
			(
				await page.request.post(publishUrl, { headers: origin, data: { key: crypto.randomUUID() } })
			).status()
		).toBe(423);

		const presentation = await page.context().newPage();
		await presentation.goto('/');
		await expect(presentation.locator('html')).toHaveAttribute('data-test-hydrated', 'true');
		await presentation.getByRole('button', { name: 'Open panel' }).click();
		await presentation.getByRole('button', { name: 'Sunday draft', exact: true }).click();
		await expect(presentation.getByText('John 3:1', { exact: true })).toBeVisible();
		await presentation.getByRole('button', { name: 'next', exact: true }).click();
		await expect(presentation.getByText('John 3:3', { exact: true })).toBeVisible();
		await presentation.close();

		await service.stop();
		await service.start();
		await Promise.all([page.reload(), fresh.reload()]);
		await expect(page.locator('html')).toHaveAttribute('data-test-hydrated', 'true');
		await expect(fresh.locator('html')).toHaveAttribute('data-test-hydrated', 'true');
		await shared.click();
		await fresh.getByRole('button', { name: /Sunday draft.*Shared draft/ }).click();
		await expect(page.getByRole('status')).toContainText('2 editing');
		await page.getByRole('button', { name: 'Share', exact: true }).click();
		await expect(page.getByText('owner@example.com', { exact: true })).toBeVisible();
		await page.getByRole('button', { name: 'Remove editor@example.com' }).click();
		await expect(fresh.getByText('Shared draft', { exact: true })).toHaveCount(0);
		await expect(
			page.locator('[aria-live="polite"]').filter({ hasText: 'Editor removed.' })
		).toHaveCount(1);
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
		await service.dispose();
	}
});

test('draft access, save recovery and deletion protect offline edits and publication', async ({
	page,
	browser,
	baseURL
}) => {
	test.setTimeout(120_000);
	const service = await collaborationService(baseURL!, page.request);
	const editorContext = await browser.newContext({ baseURL });
	const deniedContext = await browser.newContext({ baseURL });
	const origin = { Origin: baseURL! };
	try {
		await service.start();
		const { user, readSets } = await openEditor(page, { email: 'owner@example.com' });
		const control = { Authorization: `Bearer ${service.secret}`, 'X-Local-Draft-Owner': user };
		const share = page.getByRole('button', { name: 'Share', exact: true });
		await share.focus();
		await share.press('Enter');
		await page.getByLabel('Email address').fill('editor@example.com');
		await page.getByLabel('Email address').press('Enter');
		await expect(page.getByRole('status')).toContainText('1 editing');
		await expect(share).toBeFocused();
		const draftList = () => page.request.get(`${service.url}/drafts`, { headers: control });
		const [{ id }] = await (await draftList()).json();
		const path = `/api/local-drafts/${id}`;

		await share.press('Enter');
		await page.getByLabel('Email address').fill('EDITOR@EXAMPLE.COM');
		await page.getByRole('button', { name: 'Add editor' }).click();
		await expect(page.getByText('Editor access confirmed.', { exact: true })).toHaveCount(1);
		await expect(page.getByRole('button', { name: 'Remove editor@example.com' })).toHaveCount(1);
		await page.getByRole('button', { name: 'Close menu' }).press('Enter');
		await expect(share).toBeFocused();

		const denied = await deniedContext.newPage();
		for (const claims of [
			{ email: 'editor@example.com', emailVerified: false },
			{ email: 'another@example.com', emailVerified: true }
		]) {
			await openEditor(denied, claims);
			await expect(denied.getByText('Shared draft', { exact: true })).toHaveCount(0);
			expect((await denied.request.get(`${path}/ticket`)).status()).toBe(403);
			expect((await denied.request.delete(path, { headers: origin })).status()).toBe(403);
		}
		await denied.close();

		const editor = await editorContext.newPage();
		const { user: editorUser } = await openEditor(editor, {
			email: 'editor@example.com',
			emailVerified: true
		});
		await editor.getByRole('button', { name: /Persistence fixture set.*Shared draft/ }).click();
		await expect(editor.getByRole('status')).toContainText('2 editing');
		expect(
			(
				await editor.request.put(`${path}/access`, {
					headers: origin,
					data: { email: 'unauthorized@example.com' }
				})
			).status()
		).toBe(403);
		const { token } = await (await editor.request.get(`${path}/ticket`)).json();
		await verifyRoomBoundary(service.url, baseURL!, service.secret, id, token);
		await expect(references(page)).toHaveText([
			'John 3:1 (NIV)',
			'John 3:3 (NIV)',
			'John 3:4 (NIV)'
		]);

		service.failDraftSaves(true);
		await page.getByRole('button', { name: 'verse set action', exact: true }).nth(1).click();
		await expect(page.getByRole('status')).toContainText('Could not save to server');
		service.failDraftSaves(false);
		await expect(page.getByRole('status')).toContainText('2 editing', { timeout: 10_000 });
		await expect(references(editor)).toHaveText([
			'John 3:3 (NIV)',
			'John 3:1 (NIV)',
			'John 3:4 (NIV)'
		]);

		const key = randomUUID();
		const controlPath = `${service.url}/drafts/${id}`;
		const pending = await page.request.post(`${controlPath}/publish`, {
			headers: control,
			data: { key }
		});
		expect(pending.ok()).toBe(true);
		const prepared = await pending.json();
		expect(prepared.verses.map(({ reference }: { reference: string }) => reference)).toEqual([
			'John 3:3',
			'John 3:1',
			'John 3:4'
		]);
		expect(await readSets()).toHaveLength(1);

		await expect
			.poll(() =>
				editor.evaluate(async () =>
					Boolean(
						(await caches.match('/verse-sets?offline-shell=1')) &&
						navigator.serviceWorker.controller
					)
				)
			)
			.toBe(true);
		await editorContext.setOffline(true);
		await editor.reload();
		await expect(editor.getByRole('status')).toContainText('Offline');
		await editor.getByRole('button', { name: 'verse set action', exact: true }).nth(8).click();
		await expect(editor.getByRole('status')).toContainText('Edits saved on this device');
		await expect(references(editor)).toHaveCount(2);
		expect((await page.request.delete(path, { headers: origin })).ok()).toBe(true);
		expect((await page.request.delete(path, { headers: origin })).ok()).toBe(true);
		await expect(page.getByText('Shared draft', { exact: true })).toHaveCount(0);
		const completion = await page.request.post(`${controlPath}/complete`, {
			headers: control,
			data: { key, texts: ['one', 'two', 'three'] }
		});
		expect(completion.status()).toBe(403);
		expect(await readSets()).toHaveLength(1);

		await editorContext.setOffline(false);
		await expect(editor.getByText('Shared draft', { exact: true })).toHaveCount(0, {
			timeout: 15_000
		});
		await expect
			.poll(() =>
				editor.evaluate(
					async (cacheKey) => {
						return new Promise<boolean>((resolve, reject) => {
							const opening = indexedDB.open('wcf-collaboration', 1);
							opening.onerror = () => reject(opening.error);
							opening.onsuccess = () => {
								const db = opening.result;
								const read = db.transaction('drafts').objectStore('drafts').get(cacheKey);
								read.onsuccess = () => {
									db.close();
									resolve(Boolean(read.result));
								};
								read.onerror = () => {
									db.close();
									reject(read.error);
								};
							};
						});
					},
					JSON.stringify([editorUser, id])
				)
			)
			.toBe(false);
		expect((await editor.request.get(`${path}/ticket`)).status()).toBe(403);
		expect(await (await draftList()).json()).toEqual([]);
	} finally {
		await deniedContext.close();
		await editorContext.close();
		await service.dispose();
	}
});

async function verifyRoomBoundary(
	url: string,
	origin: string,
	secret: string,
	id: string,
	token: string
) {
	const NodeWebSocket = WebSocket as typeof import('undici-types').WebSocket;
	class BrowserOriginSocket extends NodeWebSocket {
		constructor(url: string) {
			super(url, { headers: { Origin: origin } });
		}
	}
	function connect(name: string, ticket: string) {
		const socket = new HocuspocusProviderWebsocket({
			url: url.replace(/^http/, 'ws'),
			WebSocketPolyfill: BrowserOriginSocket,
			maxAttempts: 1
		});
		const document = new Y.Doc();
		const provider = new HocuspocusProvider({
			name,
			token: ticket,
			document,
			websocketProvider: socket
		});
		return {
			provider,
			document,
			destroy() {
				provider.destroy();
				socket.destroy();
				document.destroy();
			}
		};
	}
	const claims = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString());
	const expired = Buffer.from(JSON.stringify({ ...claims, exp: 1 })).toString('base64url');
	const signatures = createHmac('sha256', secret).update(expired).digest('base64url');
	for (const [room, ticket] of [
		[id, `${expired}.${signatures}`],
		[randomUUID(), token]
	]) {
		const client = connect(room, ticket);
		try {
			let rejected = false;
			client.provider.on('authenticationFailed', () => {
				rejected = true;
			});
			client.provider.attach();
			await expect.poll(() => rejected).toBe(true);
		} finally {
			client.destroy();
		}
	}
	const client = connect(id, token);
	try {
		client.provider.attach();
		await expect.poll(() => client.provider.isSynced).toBe(true);
		let closed = false;
		client.provider.on('close', () => {
			closed = true;
		});
		client.document.getMap('metadata').set('schemaVersion', 'invalid');
		await expect.poll(() => closed).toBe(true);
	} finally {
		client.destroy();
	}
}
