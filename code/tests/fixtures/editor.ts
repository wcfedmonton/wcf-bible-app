import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import type { VerseSet } from '../../src/lib/utils';

export async function openEditor(
	page: Page,
	options: {
		failCreateWith?: number;
		failVerseWriteAt?: number;
		enforceAccess?: boolean;
		email?: string;
		emailVerified?: boolean;
	} = {}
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

	const claims = Buffer.from(
		JSON.stringify({
			sub: user,
			name: 'Fixture User',
			email: options.email,
			email_verified: options.emailVerified
		})
	).toString('base64');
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

	return { seed, user, readSets };
}
