import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { test } from 'node:test';

function upgradeStatus(port: number, path: string, origin: string) {
	return new Promise<number | undefined>((resolve, reject) => {
		const probe = request({
			hostname: '127.0.0.1',
			port,
			path,
			headers: {
				Origin: origin,
				Connection: 'Upgrade',
				Upgrade: 'websocket',
				'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
				'Sec-WebSocket-Version': '13'
			}
		});
		probe.on('error', reject);
		probe.on('response', (response) => {
			response.resume();
			resolve(response.statusCode);
		});
		probe.on('upgrade', (response, socket) => {
			socket.destroy();
			resolve(response.statusCode);
		});
		probe.end();
	});
}

test(
	'hosted sync limits upgrades to its origin and path and authenticates control requests',
	{ timeout: 25_000 },
	async (t) => {
		const listener = createServer().listen(0, '127.0.0.1');
		await once(listener, 'listening');
		const address = listener.address();
		assert.ok(address && typeof address === 'object');
		const { port } = address;
		await new Promise<void>((resolve, reject) =>
			listener.close((error) => (error ? reject(error) : resolve()))
		);
		const directory = await mkdtemp(join(tmpdir(), 'wcf-hosted-sync-'));
		const origin = 'https://app.example.org';
		const secret = randomBytes(32).toString('base64url');
		const entry =
			process.env.COLLABORATION_TEST_BUNDLE === '1'
				? ['dist-collaboration/service.mjs']
				: ['--import', 'tsx', 'scripts/local-collaboration.ts'];
		const service = spawn(process.execPath, entry, {
			env: {
				...process.env,
				COLLABORATION_SERVICE_MODE: 'hosted',
				COLLABORATION_SERVICE_ENABLED: '1',
				COLLABORATION_SERVICE_PORT: String(port),
				COLLABORATION_SERVICE_BIND: '127.0.0.1',
				COLLABORATION_SERVICE_DB: join(directory, 'test.sqlite'),
				COLLABORATION_APP_ORIGIN: origin,
				COLLABORATION_HOSTED_SECRET: secret
			},
			stdio: ['ignore', 'ignore', 'inherit']
		});
		t.after(async () => {
			if (service.exitCode === null && service.signalCode === null) {
				const exited = once(service, 'exit');
				service.kill();
				await exited;
			}
			await rm(directory, { recursive: true, force: true });
		});
		const addressUrl = `http://127.0.0.1:${port}`;
		let ready = false;
		for (let trial = 0; trial < 100; trial++) {
			const response = await fetch(`${addressUrl}/healthz`).catch(() => undefined);
			if (response?.ok) {
				ready = true;
				break;
			}
			if (service.exitCode !== null) break;
			await setTimeout(150);
		}
		assert.ok(ready, 'hosted service did not start');
		assert.equal((await fetch(`${addressUrl}/drafts`)).status, 403);
		assert.equal(
			(
				await fetch(`${addressUrl}/drafts`, {
					headers: {
						Authorization: `Bearer ${secret}`,
						'X-Local-Draft-Owner': 'fixture-owner'
					}
				})
			).status,
			200
		);
		assert.equal(await upgradeStatus(port, '/sync', 'https://elsewhere.example.org'), 403);
		assert.equal(await upgradeStatus(port, '/drafts', origin), 403);
		assert.equal(await upgradeStatus(port, '/sync', origin), 101);
	}
);
