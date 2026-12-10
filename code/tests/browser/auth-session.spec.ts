import { expect, test, type Page } from '@playwright/test';
import { openEditor } from '../fixtures/editor';

async function openAuth(page: Page, path: string) {
	await page.goto(path, { waitUntil: 'domcontentloaded' });
	await expect(page.locator('html')).toHaveAttribute('data-test-hydrated', 'true', {
		timeout: 20_000
	});
	return {
		email: page.locator('input[name="Email Address"]'),
		password: page.locator('input[name="password"]'),
		submit: page.locator('button[type=submit]')
	};
}

function knownRegression() {
	test.fail(process.env.AUTH_STRICT !== '1', 'Known authentication regression from TEST_PLAN.md');
}

test('validates registration fields and the minimum password length (AUTH-01)', async ({
	page
}) => {
	const { email, password, submit } = await openAuth(page, '/register');
	await expect(submit).toBeDisabled();
	await page.locator('input[name="Full Name"]').fill('Fixture User');
	await email.fill('fixture@example.test');
	await password.fill('abcdefg');
	await expect(submit).toBeDisabled();
	await password.fill('abcdefgh');
	await expect(submit).toBeEnabled();
	await email.fill('invalid address');
	await expect(submit).toBeDisabled();
	await password.locator('..').getByRole('button').click();
	await expect(password).toHaveAttribute('type', 'text');
	await password.locator('..').getByRole('button').click();
	await expect(password).toHaveAttribute('type', 'password');
});

test('re-enables sign-in after incorrect credentials (AUTH-01)', async ({ page }) => {
	const { email, password, submit } = await openAuth(page, '/login');
	await page.route('**/api/auth/login', (route) =>
		route.fulfill({ status: 401, json: { message: 'Wrong credentials' } })
	);
	await email.fill('fixture@example.test');
	await password.fill('fixture password');
	await submit.click();
	await expect(page.getByText('Incorrect email or password.')).toBeVisible();
	await expect(submit).toBeEnabled();
});

for (const path of ['/login', '/register']) {
	test(`can retry ${path} after a network rejection (AUTH-01)`, async ({ page }) => {
		const { email, password, submit } = await openAuth(page, path);
		if (path === '/register') await page.locator('input[name="Full Name"]').fill('Fixture User');
		await email.fill('fixture@example.test');
		await password.fill('fixture password');
		await page.route(`**/api/auth${path}`, (route) => route.abort('failed'), { times: 1 });
		const rejected = page.waitForEvent('requestfailed', {
			predicate: (request) => request.url().endsWith('/api/auth' + path)
		});
		await submit.click();
		await rejected;

		knownRegression();
		await expect.soft(submit).toBeEnabled();
		await expect.soft(page.getByRole('status')).toBeHidden();
	});
}

for (const path of ['/verse-sets', '/verse-sets/']) {
	test(`guest navigation to ${path} reaches sign-in (AUTH-02)`, async ({ page }) => {
		await page.goto(path);
		await expect(page).toHaveURL(/\/login$/);
		await expect(page.locator('button[type=submit]')).toHaveText('Sign in');
	});
}

test('logout clears local cookies and stops private-page entry (AUTH-02)', async ({ page }) => {
	await openEditor(page);
	const logout = await page.request.post('/api/auth/logout');
	expect(logout.ok()).toBe(true);
	const cookies = (await page.context().cookies()).map((cookie) => cookie.name);
	expect(cookies).not.toContain('idToken');
	expect(cookies).not.toContain('accessToken');
	expect(cookies).not.toContain('refreshToken');
	await page.reload();
	await expect(page).toHaveURL(/\/login$/);
});

test('a rejected Google exchange stays on the sign-in page (AUTH-03)', async ({
	page,
	baseURL
}) => {
	await openAuth(page, '/login');
	await page
		.context()
		.route('https://accounts.google.com/**', (route) =>
			route.fulfill({
				status: 302,
				headers: { location: baseURL + '/register/callback?code=fixture' }
			})
		);
	await page.route('**/api/auth/token', (route) =>
		route.fulfill({ status: 400, json: { message: 'Invalid grant' } })
	);
	const exchange = page.waitForResponse((response) => response.url().endsWith('/api/auth/token'));
	await page.getByRole('button', { name: /Continue with Google/i }).click();
	expect((await exchange).status()).toBe(400);

	knownRegression();
	await expect.soft(page.getByRole('alert').filter({ hasText: /\S/ })).toBeVisible();
	await expect.soft(page).toHaveURL(/\/login$/);
});
