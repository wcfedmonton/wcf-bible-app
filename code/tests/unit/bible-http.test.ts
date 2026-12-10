import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BibleProviderError, createBibleHttpClient } from '../../src/lib/server/bibleHttp';

const url = 'https://provider.example/verses/1';
const otherUrl = 'https://provider.example/verses/2';

test('coalesces concurrent lookups and reuses the HTTP response within its freshness lifetime', async (t) => {
	const upstream = t.mock.method(globalThis, 'fetch', async () =>
		Response.json(
			{ text: 'Fixture verse' },
			{ headers: { 'Cache-Control': 'public, max-age=120', Age: '60' } }
		)
	);
	const read = createBibleHttpClient((data) => data);
	const start = Date.now();
	const [first, second] = await Promise.all([read(url, {}), read(url, {})]);
	assert.deepEqual(first, second);
	assert.ok(first.expiresAt >= start + 60_000 && first.expiresAt <= Date.now() + 60_000);
	assert.deepEqual(await read(url, {}), first);
	assert.equal(upstream.mock.callCount(), 1);
});

test('does not reuse expired or non-cacheable responses', async (t) => {
	const upstream = t.mock.method(globalThis, 'fetch', async (input: string) =>
		Response.json(
			{ text: 'Fixture verse' },
			{
				headers:
					input === url
						? { 'Cache-Control': 'public, max-age=10', Age: '10' }
						: { 'Cache-Control': 'private, max-age=120' }
			}
		)
	);
	const read = createBibleHttpClient((data) => data);
	for (const passage of [url, otherUrl]) {
		await read(passage, {});
		await read(passage, {});
	}
	assert.equal(upstream.mock.callCount(), 4);
});

test('serves cache hits during a provider cooldown and stops new requests until Retry-After', async (t) => {
	const upstream = t.mock.method(globalThis, 'fetch', async (input: string) =>
		input === url
			? Response.json({ text: 'Fixture verse' }, { headers: { 'Cache-Control': 'max-age=120' } })
			: new Response('Rate limited', { status: 429, headers: { 'Retry-After': '300' } })
	);
	const read = createBibleHttpClient((data) => data);
	const cached = await read(url, {});
	const wasLimited = (error: unknown) =>
		error instanceof BibleProviderError && error.upstreamStatus === 429 && error.retryAfter === 300;
	await assert.rejects(read(otherUrl, {}), wasLimited);
	await assert.rejects(read(otherUrl + '/3', {}), wasLimited);
	assert.deepEqual(await read(url, {}), cached);
	assert.equal(upstream.mock.callCount(), 2);
});
