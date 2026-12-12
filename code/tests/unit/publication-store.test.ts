import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { publicationStore } from '../../scripts/publication-store';

test('a publication stays hidden until its draft snapshot commits and only its owner can delete it', (t) => {
	const db = new DatabaseSync(':memory:');
	t.after(() => db.close());
	db.exec(`CREATE TABLE drafts (id TEXT PRIMARY KEY, deleted INTEGER);
		INSERT INTO drafts VALUES ('draft', 0), ('removed-draft', 0)`);
	const store = publicationStore(db);
	const prepared = store.begin('owner', 'draft', 'retry-key', 'Sunday', [
		{ reference: 'John 3:16', translation: 'NIV' }
	]);
	const set = {
		id: prepared.id,
		name: prepared.name,
		lastEdited: 'Dec 12, 2026',
		verses: [
			{
				orderId: 1,
				verseSetId: prepared.id,
				verseReference: 'John 3:16',
				translation: 'NIV',
				text: 'Fixture text'
			}
		]
	};
	assert.deepEqual(store.list('owner'), []);
	assert.equal(store.complete(set), true);
	assert.equal(store.complete(set), false);
	assert.deepEqual(store.find('owner', 'draft', 'retry-key')?.set, set);
	assert.deepEqual(store.list('owner'), [set]);
	assert.deepEqual(store.list('other'), []);
	assert.equal(store.mutate('other', prepared.id, 'DELETE'), 403);
	assert.deepEqual(store.list('owner'), [set]);

	const interrupted = store.begin(
		'owner',
		'removed-draft',
		'retry-key',
		'Removed',
		prepared.verses
	);
	db.exec("UPDATE drafts SET deleted = 1 WHERE id = 'removed-draft'");
	assert.equal(store.complete({ ...set, id: interrupted.id }), false);
	assert.deepEqual(store.list('owner'), [set]);
	assert.equal(store.mutate('owner', prepared.id, 'DELETE'), 200);
	assert.equal(store.mutate('owner', prepared.id, 'DELETE'), 200);
	assert.deepEqual(store.list('owner'), []);
});
