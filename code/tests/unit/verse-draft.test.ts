import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as Y from 'yjs';
import { VerseDraft } from '../../src/lib/collaboration/verseDraft';

const verse = (reference: string) => ({ reference, translation: 'KJV' });

function replicas() {
	const first = new Y.Doc();
	const second = new Y.Doc();
	let id = 0;
	const a = new VerseDraft(first, () => `a-${++id}`);
	const b = new VerseDraft(second, () => `b-${++id}`);
	a.seed('Faith in Practice', [verse('Hebrews 11:1'), verse('James 2:17'), verse('Romans 10:17')]);
	const initial = Y.encodeStateAsUpdate(first);
	Y.applyUpdate(second, initial);
	const startingVector = Y.encodeStateVector(first);

	function merge(reverse = false) {
		const updates = [first, second].map((doc) => Y.encodeStateAsUpdate(doc, startingVector));
		if (reverse) updates.reverse();
		for (const doc of [first, second]) {
			for (const update of updates) {
				Y.applyUpdate(doc, update);
				Y.applyUpdate(doc, update);
			}
		}
		const restored = new Y.Doc();
		Y.applyUpdate(restored, initial);
		for (const update of updates.reverse()) Y.applyUpdate(restored, update);
		assert.deepEqual(a.verses, b.verses);
		assert.equal(a.name, b.name);
		const fresh = new VerseDraft(restored);
		assert.deepEqual(fresh.verses, a.verses);
		assert.equal(fresh.name, a.name);
		assert.equal(new Set(a.verses.map(({ id }) => id)).size, a.verses.length);
		restored.destroy();
	}

	return { a, b, merge, close: () => [first, second].forEach((doc) => doc.destroy()) };
}

test('concurrent inserts of the same reference can be reordered without duplicating IDs', (t) => {
	const { a, b, merge, close } = replicas();
	t.after(close);
	const target = a.verses[1].id;
	const first = a.add(verse('John 3:16'), target);
	const second = b.add(verse('John 3:16'), target);
	merge();
	assert.deepEqual(
		a.verses.slice(1, 3).map(({ id }) => id),
		[first, second]
	);

	const entry = a.verses[0].id;
	a.move(entry, second);
	merge(true);
	assert.deepEqual(
		a.verses.slice(0, 3).map(({ id }) => id),
		[first, entry, second]
	);
});

test('a draft seeds once and renames, adds, removes and moves in local transactions', () => {
	const doc = new Y.Doc();
	const draft = new VerseDraft(doc);
	let updates = 0;
	doc.on('update', () => updates++);
	draft.seed('Rehearsal', [verse('John 3:16')]);
	assert.equal(updates, 1);
	assert.throws(() => draft.seed('Duplicate', []), /already been seeded/);
	const first = draft.verses[0].id;
	const added = draft.add(verse('Acts 1:8'), first);
	draft.move(added);
	assert.deepEqual(
		draft.verses.map(({ id }) => id),
		[first, added]
	);
	draft.remove(first);
	draft.rename('Sunday');
	assert.equal(draft.name, 'Sunday');
	assert.deepEqual(
		draft.verses.map(({ id }) => id),
		[added]
	);
	assert.equal(updates, 5);
	doc.destroy();
});

test('repeated insertion into a narrowing gap preserves the requested order', () => {
	const doc = new Y.Doc();
	const draft = new VerseDraft(doc);
	draft.seed('Rehearsal', [verse('John 3:16'), verse('Acts 1:8')]);
	const [first, last] = draft.verses;
	const inserted: string[] = [];
	let before = last.id;
	for (let i = 0; i < 256; i++) {
		before = draft.add(verse('Psalm 23:1'), before);
		inserted.push(before);
	}
	assert.deepEqual(
		draft.verses.map(({ id }) => id),
		[first.id, ...inserted.reverse(), last.id]
	);
	doc.destroy();
});

test('1,000 disconnected edit sequences converge with replay and reversed delivery', () => {
	for (let scenario = 0; scenario < 1_000; scenario++) {
		const { a, b, merge, close } = replicas();
		try {
			const [first, contested, last] = a.verses;
			const addedA = a.add(verse('John 3:16'), scenario & 1 ? first.id : contested.id);
			const addedB = b.add(verse('Acts 1:8'), scenario & 2 ? last.id : contested.id);
			a.move(contested.id, scenario & 4 ? first.id : undefined);
			b.move(contested.id, scenario & 8 ? last.id : first.id);
			a.rename(`Speaker ${scenario}`);
			b.rename(`Operator ${scenario}`);
			if (scenario & 16) b.remove(contested.id);

			// Vary the number and mix of edits made while the replicas are disconnected.
			let seed = scenario + 1;
			for (let step = 0; step < 8; step++) {
				seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
				const draft = seed & 1 ? a : b;
				const entries = draft.verses;
				draft.move(
					entries[(seed >>> 8) % entries.length].id,
					entries[(seed >>> 16) % entries.length].id
				);
			}

			merge(Boolean(scenario & 32));
			const ids = a.verses.map(({ id }) => id);
			assert.ok(
				ids.includes(addedA) && ids.includes(addedB),
				`lost an independent add in ${scenario}`
			);
			assert.equal(
				ids.includes(contested.id),
				!(scenario & 16),
				`delete versus move in ${scenario}`
			);
		} finally {
			close();
		}
	}
});
