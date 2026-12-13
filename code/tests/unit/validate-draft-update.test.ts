import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as Y from 'yjs';
import { VerseDraft } from '../../src/lib/collaboration/verseDraft';
import { validateDraftUpdate } from '../../src/lib/collaboration/validateDraftUpdate';

test('validates merged edits without mutating the live draft', () => {
	const live = new Y.Doc();
	const client = new Y.Doc();
	try {
		const draft = new VerseDraft(live);
		draft.seed('Rehearsal', [{ reference: 'John 3:16', translation: 'NIV' }]);
		Y.applyUpdate(client, Y.encodeStateAsUpdate(live));
		const vector = Y.encodeStateVector(live);
		const editor = new VerseDraft(client);
		editor.add({ reference: 'Romans 8:28', translation: 'ASV' });
		const update = Y.encodeStateAsUpdate(client, vector);
		validateDraftUpdate(live, update);
		assert.equal(draft.verses.length, 1);
		Y.applyUpdate(live, update);
		assert.equal(draft.verses.length, 2);
		validateDraftUpdate(live, update);

		const nextVector = Y.encodeStateVector(live);
		editor.add({ reference: 'John 900:1', translation: 'NIV' });
		assert.throws(
			() => validateDraftUpdate(live, Y.encodeStateAsUpdate(client, nextVector)),
			/reference/
		);
		assert.equal(draft.verses.length, 2);
	} finally {
		client.destroy();
		live.destroy();
	}
});

test('rejects schema changes and unrelated shared roots', () => {
	for (const mutate of [
		(doc: Y.Doc) => doc.getMap('metadata').delete('schemaVersion'),
		(doc: Y.Doc) => doc.getMap('unexpected').set('field', 'value')
	]) {
		const live = new Y.Doc();
		const client = new Y.Doc();
		try {
			new VerseDraft(live).seed('Rehearsal', []);
			Y.applyUpdate(client, Y.encodeStateAsUpdate(live));
			mutate(client);
			assert.throws(
				() => validateDraftUpdate(live, Y.encodeStateAsUpdate(client, Y.encodeStateVector(live))),
				/Invalid shared draft/
			);
			assert.equal(new VerseDraft(live).name, 'Rehearsal');
		} finally {
			client.destroy();
			live.destroy();
		}
	}
});
