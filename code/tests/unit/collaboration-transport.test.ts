import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collaborationTransport } from '../../src/lib/collaboration/transportConfig';

const app = new URL('https://app.example.org/verse-sets');
const hosted = {
	COLLABORATION_HOSTED_ENABLED: '1',
	COLLABORATION_APP_ORIGIN: app.origin,
	COLLABORATION_CONTROL_URL: 'https://sync.example.org/control/',
	COLLABORATION_WEBSOCKET_URL: 'wss://sync.example.org/sync',
	COLLABORATION_HOSTED_SECRET: 'a'.repeat(43)
};

test('hosted transport requires explicit enablement, a trusted origin and TLS', () => {
	assert.deepEqual(collaborationTransport(app, hosted, false), {
		mode: 'hosted',
		control: 'https://sync.example.org/control',
		websocket: 'wss://sync.example.org/sync',
		secret: hosted.COLLABORATION_HOSTED_SECRET
	});
	for (const environment of [
		{ COLLABORATION_HOSTED_ENABLED: '0' },
		{ COLLABORATION_APP_ORIGIN: 'https://another.example.org' },
		{ COLLABORATION_CONTROL_URL: 'http://sync.example.org/control' },
		{ COLLABORATION_CONTROL_URL: 'https://user@sync.example.org/control' },
		{ COLLABORATION_WEBSOCKET_URL: 'ws://sync.example.org/sync' },
		{ COLLABORATION_HOSTED_SECRET: 'short' }
	]) {
		assert.equal(collaborationTransport(app, { ...hosted, ...environment }, false), undefined);
	}
});

test('development retains loopback transport and production ignores loopback secrets', () => {
	const environment = { COLLABORATION_LOCAL_SECRET: 'fixture', COLLABORATION_LOCAL_PORT: '4198' };
	const loopback = new URL('http://localhost:5173/verse-sets');
	assert.equal(
		collaborationTransport(loopback, environment, true)?.websocket,
		'ws://127.0.0.1:4198'
	);
	assert.equal(collaborationTransport(loopback, environment, false), undefined);
	assert.equal(collaborationTransport(app, environment, true), undefined);
});

test('hosted app configuration can refer to a runtime secret without embedding its value', () => {
	const config = collaborationTransport(
		app,
		{
			...hosted,
			COLLABORATION_HOSTED_SECRET: undefined,
			COLLABORATION_HOSTED_SECRET_ID: 'staging/collaboration/control'
		},
		false
	);
	assert.equal(config?.mode, 'hosted');
	assert.equal(config?.mode === 'hosted' && config.secretId, 'staging/collaboration/control');
	assert.equal(config?.secret, undefined);
});
