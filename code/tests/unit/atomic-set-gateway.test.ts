import assert from 'node:assert/strict';
import { test } from 'node:test';
import { atomicSetGateway } from '../../src/lib/server/atomicSetGateway';

const endpoint = 'https://gateway.example.org/bible';
const id = '4ac2826e-2386-41c7-aa90-99148497753f';
const sidecarId = `published-${id}`;
const snapshot = {
	id: sidecarId,
	name: 'Sunday draft',
	lastEdited: '2026-12-12T12:00:00Z',
	verses: [
		{
			verseSetId: sidecarId,
			verseReference: 'Romans 8:28',
			orderId: 1,
			translation: 'NIV',
			text: 'Fixture one'
		},
		{
			verseSetId: sidecarId,
			verseReference: 'John 3:16',
			orderId: 2,
			translation: 'ASV',
			text: 'Fixture two'
		}
	]
};

test('activation requires the complete versioned atomic gateway contract', async () => {
	assert.equal(atomicSetGateway('http://gateway.example.org', 'test'), undefined);
	const incomplete = atomicSetGateway(endpoint, 'test', async () =>
		Response.json({ version: 1, atomicPublication: true })
	);
	assert.equal(await incomplete!.available(), false);
	const unavailable = atomicSetGateway(
		endpoint,
		'test',
		async () => new Response(null, { status: 404 })
	);
	assert.equal(await unavailable!.available(), false);
	const gateway = atomicSetGateway(endpoint, 'test', async (url, init) => {
		assert.equal(url, `${endpoint}/collaboration/capabilities`);
		assert.equal(new Headers(init?.headers).get('Authorization'), 'test');
		assert.equal(init?.redirect, 'error');
		return Response.json({ version: 1, atomicPublication: true, ownerConditionalDeletion: true });
	});
	assert.equal(await gateway!.available(), true);
});

test('a retry sends the same complete snapshot to the same gateway set ID', async () => {
	let requests = 0;
	const gateway = atomicSetGateway(endpoint, 'test', async (url, init) => {
		requests++;
		assert.equal(url, `${endpoint}/collaboration/publications/${id}`);
		assert.equal(init?.method, 'PUT');
		const { set } = JSON.parse(String(init.body));
		assert.equal(set.id, id);
		assert.deepEqual(
			set.verses,
			snapshot.verses.map((verse) => ({ ...verse, verseSetId: id }))
		);
		if (requests === 1) throw new Error('Response lost');
		return Response.json({ set });
	});
	assert.equal((await gateway!.publish(snapshot)).status, 502);
	const retry = await gateway!.publish(snapshot);
	assert.equal(retry.status, 200);
	assert.equal((await retry.json()).set.id, id);
	assert.equal(requests, 2);
});

test('whole-set deletion is a single gateway operation and preserves ownership denial', async () => {
	let requests = 0;
	const gateway = atomicSetGateway(endpoint, 'test', async (url, init) => {
		requests++;
		assert.equal(url, `${endpoint}/collaboration/sets/${id}`);
		assert.equal(init?.method, 'DELETE');
		assert.equal(init?.body, undefined);
		return new Response(null, { status: 403 });
	});
	assert.equal((await gateway!.deleteWholeSet(id)).status, 403);
	assert.equal(requests, 1);
});

test('publication confirmation must match every verse and its position', async () => {
	const gateway = atomicSetGateway(endpoint, 'test', async (_url, init) => {
		const { set } = JSON.parse(String(init?.body));
		set.verses.pop();
		return Response.json({ set });
	});
	assert.equal((await gateway!.publish(snapshot)).status, 502);

	const reordered = atomicSetGateway(endpoint, 'test', async (_url, init) => {
		const { set } = JSON.parse(String(init?.body));
		set.verses.reverse();
		return Response.json({ set });
	});
	assert.equal((await reordered!.publish(snapshot)).status, 200);
});

test('a retry after deletion is terminal for that publication ID', async () => {
	const gateway = atomicSetGateway(
		endpoint,
		'test',
		async () => new Response(null, { status: 410 })
	);
	assert.equal((await gateway!.publish(snapshot)).status, 410);
});
