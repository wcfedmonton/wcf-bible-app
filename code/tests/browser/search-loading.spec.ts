import { expect, test, type Page, type Route } from '@playwright/test';

const lookup = '**/api/verses?*';
const references = '**/api/references?*';
const recoveryText = 'Synthetic verse for a successful retry';
const recoveryPayload = { verses: [{ id: 1, text: recoveryText }], numVerses: 1 };
const recoveryDeadline = 10_000;

type Search = {
	name: string;
	path: string;
	entry: 'type' | 'keyboard' | 'pointer';
	phrase?: boolean;
};

const searches: Search[] = [
	{ name: 'home phrase preview', path: '/', entry: 'type', phrase: true },
	{ name: 'home keyboard suggestion', path: '/', entry: 'keyboard' },
	{ name: 'home pointer suggestion', path: '/', entry: 'pointer' },
	{ name: 'verse-set editor reference', path: '/verse-sets', entry: 'type' },
	{ name: 'verse-set editor phrase', path: '/verse-sets', entry: 'type', phrase: true }
];

const faults = {
	'network rejection': (route: Route) => route.abort('failed'),
	'HTTP 429': (route: Route) => route.fulfill({ status: 429, json: { message: 'Rate limited' } }),
	'HTTP 500': (route: Route) =>
		route.fulfill({ status: 500, json: { message: 'Fixture failure' } }),
	'non-JSON body': (route: Route) =>
		route.fulfill({ contentType: 'text/html', body: '<p>Offline</p>' }),
	'wrong JSON shape': (route: Route) => route.fulfill({ json: { verses: null } })
};

function gate() {
	let release!: () => void;
	const wait = new Promise<void>((resolve) => {
		release = resolve;
	});
	return { wait, release };
}

async function openSearch(page: Page, search: Search) {
	if (search.path === '/verse-sets') {
		const claims = Buffer.from(JSON.stringify({ sub: 'test-user', name: 'Fixture User' })).toString(
			'base64'
		);
		await page.context().addCookies(
			Object.entries({
				idToken: `fixture.${claims}.fixture`,
				accessToken: 'fixture',
				refreshToken: 'fixture'
			}).map(([name, value]) => ({ name, value, url: test.info().project.use.baseURL! }))
		);
	}

	await page.goto(search.path, { waitUntil: 'domcontentloaded' });
	await expect(page.locator('html')).toHaveAttribute('data-test-hydrated', 'true', {
		timeout: 20_000
	});
	if (search.path === '/') {
		await page.getByRole('button', { name: 'Search by verse or phrase...' }).click();
		await expect(page.getByRole('dialog')).toBeVisible();
		await expect(page.getByRole('searchbox')).toBeFocused();
	}
	return {
		input:
			search.path === '/'
				? page.getByPlaceholder('Search by verse or phrase...')
				: page.getByRole('textbox'),
		spinner: page.locator('.animate-spin'),
		alert: page.getByRole('alert').filter({ hasText: /\S/ })
	};
}

async function submit(page: Page, search: Search, query = 'John 3:16') {
	const input =
		search.path === '/'
			? page.getByPlaceholder('Search by verse or phrase...')
			: page.getByRole('textbox');
	await input.fill(query);
	if (search.path !== '/') await input.press('Enter');
}

async function stubSuccess(page: Page) {
	await page.route(lookup, (route) => {
		const query = new URL(route.request().url()).searchParams.get('query');
		const id = query === 'John.3' ? 16 : 1;
		return route.fulfill({ json: { verses: [{ id, text: recoveryText }], numVerses: 1 } });
	});
	await page.route(references, (route) => route.fulfill({ json: { suggestions: ['John 3:16'] } }));
}

async function expectRecovery(
	page: Page,
	search: Search,
	controls: Awaited<ReturnType<typeof openSearch>>,
	errors: string[]
) {
	const options = { timeout: recoveryDeadline };
	await Promise.all([
		expect.soft(controls.spinner, 'loading clears without an outside click').toBeHidden(options),
		expect.soft(controls.input, 'the search field accepts a retry').toBeEnabled(options),
		expect.soft(controls.alert, 'an accessible error is shown').toBeVisible(options)
	]);

	if ((await controls.input.isVisible()) && (await controls.input.isEnabled())) {
		await submit(page, { ...search, entry: 'type' }, 'Genesis 1:1');
		await expect
			.soft(page.getByText(recoveryText, { exact: true }), 'a retry completes on the same page')
			.toBeVisible();
	}

	expect(errors, 'no uncaught page errors').toEqual([]);
}

for (const search of searches) {
	test.describe(search.name, () => {
		test('shows the requested verse on a successful lookup', async ({ page }) => {
			const controls = await openSearch(page, search);
			await stubSuccess(page);
			await submit(page, search, search.phrase ? 'a fixture phrase' : undefined);
			await expect(page.getByText(recoveryText, { exact: true })).toBeVisible();
			await expect(
				page.getByText(search.path === '/' ? 'John 3:16' : 'John 3:16 (NIV)', { exact: true })
			).toBeVisible();
			if (search.path === '/') {
				const dialog = page.getByRole('dialog');
				const result = dialog.getByRole('button', { name: 'John 3:16' });
				await expect(result).toHaveText(/Synthetic verse for a successful retry/);
				if (search.entry === 'pointer') {
					await result.click();
				} else {
					if (search.entry === 'keyboard') await controls.input.press('ArrowDown');
					await controls.input.press('Enter');
				}
				await expect(dialog).toBeHidden();
				await expect(page.getByText(recoveryText, { exact: true })).toBeVisible();
				await expect(page.getByRole('button', { name: 'NIV', exact: true })).toBeVisible();
			}
			await expect(controls.spinner).toBeHidden();
		});

		for (const [fault, respond] of [
			...Object.entries(faults),
			['request stalls', undefined]
		] as const) {
			test(`recovers when the ${search.phrase ? 'phrase' : 'verse'} request returns ${fault}`, async ({
				page
			}) => {
				const pageErrors: string[] = [];
				page.on('pageerror', (error) => pageErrors.push(error.message));
				const controls = await openSearch(page, search);
				await stubSuccess(page);

				const pending = gate();
				const received = gate();
				const stallAfterClick = search.entry === 'pointer' && !respond;
				const endpoint = stallAfterClick
					? (url: URL) => url.pathname === '/api/verses' && !url.searchParams.has('verse')
					: search.phrase
						? references
						: lookup;
				await page.route(
					endpoint,
					async (route) => {
						received.release();
						await pending.wait;
						if (respond) {
							await respond(route);
						} else {
							await route.fulfill({
								json: search.phrase ? { suggestions: ['John 3:16'] } : recoveryPayload
							});
						}
					},
					{ times: 1 }
				);

				try {
					await submit(page, search, search.phrase ? 'a fixture phrase' : undefined);
					if (stallAfterClick) {
						await page.getByRole('dialog').getByRole('button', { name: 'John 3:16' }).click();
					}
					await received.wait;
					await expect(controls.spinner, 'the request enters the loading state').toBeVisible();
					if (respond) pending.release();
					await expectRecovery(page, search, controls, pageErrors);
				} finally {
					pending.release();
				}
			});
		}
	});
}
