import { expect, test, type Page } from '@playwright/test';
import { collaborationService } from '../fixtures/collaboration-service';
import { openEditor } from '../fixtures/editor';

test.skip(
	process.env.PLAYWRIGHT_COLLABORATION !== '1' ||
		process.env.PLAYWRIGHT_COLLABORATION_BENCHMARK !== '1',
	'Enable the local collaboration benchmark explicitly.'
);

const initialOrder = ['John 3:1 (NIV)', 'John 3:3 (NIV)', 'John 3:4 (NIV)'];
const onlineEdits = 200;
const reconnectTrials = 10;
const offlineEdits = 20;

function summarize(samples: number[]) {
	const sorted = [...samples].sort((a, b) => a - b);
	const center = Math.floor(sorted.length / 2);
	const median = sorted.length % 2 ? sorted[center] : (sorted[center - 1] + sorted[center]) / 2;
	return {
		samples: sorted.length,
		medianMs: Math.round(median),
		p95Ms: Math.round(sorted[Math.ceil(sorted.length * 0.95) - 1])
	};
}

async function waitForOrder(page: Page, order: string[]) {
	const matched = await page.waitForFunction(
		(expected) => {
			const rendered = Array.from(document.querySelectorAll('p'), (element) =>
				element.textContent?.trim()
			).filter((value) => value && /^John 3:[134] \(NIV\)$/.test(value));
			return (
				expected.every((reference, index) => reference === rendered[index]) &&
				expected.length === rendered.length
			);
		},
		order,
		{ timeout: 15_000 }
	);
	await matched.dispose();
}

test('measure local edit-to-render and offline reconnect latency', async ({
	page,
	browser,
	baseURL
}, testInfo) => {
	test.setTimeout(240_000);
	const service = await collaborationService(baseURL!, page.request);
	const receiverContext = await browser.newContext({ baseURL });
	try {
		await service.start();
		await openEditor(page, { email: 'owner@example.com', emailVerified: true });
		const receiver = await receiverContext.newPage();
		await openEditor(receiver, { email: 'editor@example.com', emailVerified: true });

		await page.getByRole('button', { name: 'Share', exact: true }).click();
		await page.getByLabel('Email address').fill('editor@example.com');
		await page.getByRole('button', { name: 'Add editor', exact: true }).click();
		const draftRow = (editor: Page) =>
			editor.getByRole('button', { name: /Persistence fixture set.*Shared draft/ });
		await expect(draftRow(page)).toBeVisible();
		await receiver.reload();
		await expect(receiver.locator('html')).toHaveAttribute('data-test-hydrated', 'true');
		await draftRow(page).click();
		await draftRow(receiver).click();
		await expect(page.getByRole('status')).toContainText('2 editing', { timeout: 15_000 });
		await expect(receiver.getByRole('status')).toContainText('2 editing', { timeout: 15_000 });
		await waitForOrder(receiver, initialOrder);

		let expected = [...initialOrder];
		const move = (target: Page, row: number) =>
			target.getByRole('button', { name: 'verse set action', exact: true }).nth(3 * row + 1);
		const movedOrder = (order: string[], row: number) => {
			const next = [...order];
			[next[row], next[row + 1]] = [next[row + 1], next[row]];
			return next;
		};

		// Warm the editor and observer before collecting samples.
		await move(page, 0).click();
		expected = movedOrder(expected, 0);
		await waitForOrder(receiver, expected);

		const editTimes: number[] = [];
		for (let sample = 0; sample < onlineEdits; sample++) {
			expected = movedOrder(expected, 0);
			const started = performance.now();
			await move(page, 0).click();
			await waitForOrder(receiver, expected);
			editTimes.push(performance.now() - started);
		}

		await expect
			.poll(
				() =>
					receiver.evaluate(async () =>
						Boolean(
							(await caches.match('/verse-sets?offline-shell=1')) &&
							navigator.serviceWorker.controller
						)
					),
				{ timeout: 20_000 }
			)
			.toBe(true);
		const reconnectTimes: number[] = [];
		for (let sample = 0; sample < reconnectTrials; sample++) {
			const before = [...expected];
			await receiverContext.setOffline(true);
			await receiver.reload();
			await expect(receiver.getByRole('status')).toContainText('Offline');
			await waitForOrder(receiver, expected);
			for (let operation = 0; operation < offlineEdits; operation++) {
				const row = operation === offlineEdits - 1 ? 1 : 0;
				await move(receiver, row).click();
				expected = movedOrder(expected, row);
			}
			await expect(receiver.getByRole('status')).toContainText('Edits saved on this device');
			await receiver.reload();
			await waitForOrder(receiver, expected);
			await waitForOrder(page, before);

			const started = performance.now();
			await receiverContext.setOffline(false);
			await Promise.all([
				waitForOrder(page, expected),
				waitForOrder(receiver, expected),
				expect(receiver.getByRole('status')).toContainText('2 editing', { timeout: 15_000 })
			]);
			reconnectTimes.push(performance.now() - started);
		}

		const report = {
			environment: 'Loopback with two isolated browser contexts on one host',
			platform: process.platform,
			node: process.version,
			browser: browser.version(),
			editToRemoteRender: summarize(editTimes),
			reconnectToConvergence: summarize(reconnectTimes),
			offlineEditsPerTrial: offlineEdits,
			rawSamplesMs: { editTimes, reconnectTimes }
		};
		console.info(JSON.stringify({ ...report, rawSamplesMs: undefined }));
		await testInfo.attach('collaboration-benchmark.json', {
			body: JSON.stringify(report, null, 2),
			contentType: 'application/json'
		});
	} finally {
		await receiverContext.close();
		await service.dispose();
	}
});
