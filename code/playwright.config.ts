import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.PLAYWRIGHT_PORT ?? 4175);
const origin = `http://127.0.0.1:${port}`;
const collaboration = process.env.PLAYWRIGHT_COLLABORATION === '1';

export default defineConfig({
	testDir: './tests/browser',
	fullyParallel: true,
	timeout: 60_000,
	use: {
		...devices['Desktop Chrome'],
		baseURL: origin,
		channel: process.env.PLAYWRIGHT_CHANNEL,
		trace: 'retain-on-failure'
	},
	webServer: {
		command: `npm run dev -- --config tests/fixtures/vite.config.ts --host 127.0.0.1 --port ${port} --strictPort`,
		url: origin,
		timeout: 120_000,
		env: {
			...(collaboration && {
				COLLABORATION_LOCAL_SECRET: 'local-browser-fixture',
				COLLABORATION_LOCAL_PORT: String(port + 1)
			}),
			GATEWAY_ENDPOINT: origin + '/__test/gateway',
			PUBLIC_DOMAIN: origin,
			PUBLIC_GOOGLE_CLIENT_ID: 'test',
			GOOGLE_CLIENT_SECRET: 'test',
			USER_POOL_ID: 'test',
			_AWS_ACCESS_KEY: 'test',
			_AWS_SECRET_KEY: 'test',
			USER_POOL_CLIENT_ID: 'test',
			USER_POOL_CLIENT_SECRET: 'test',
			GOOGLE_DEFAULT_PASSWORD: 'test',
			YVP_APP_KEY: 'test',
			API_BIBLE_APP_KEY: 'test'
		}
	}
});
