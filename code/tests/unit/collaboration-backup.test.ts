import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { promisify } from 'node:util';

test('the backup command restores a SQLite copy without overwriting an existing file', async (t) => {
	const directory = await mkdtemp(join(tmpdir(), 'wcf-backup-cli-'));
	t.after(() => rm(directory, { recursive: true, force: true }));
	const source = join(directory, 'original.sqlite');
	const backup = join(directory, 'backup.sqlite');
	const restored = join(directory, 'restored.sqlite');
	const db = new DatabaseSync(source);
	try {
		db.exec("CREATE TABLE drafts (name TEXT); INSERT INTO drafts VALUES ('Rehearsal');");
	} finally {
		db.close();
	}

	const entry =
		process.env.COLLABORATION_TEST_BUNDLE === '1'
			? ['dist-collaboration/backup.mjs']
			: ['--import', 'tsx', 'scripts/backup-collaboration.ts'];
	const copy = (from: string, to: string) =>
		promisify(execFile)(process.execPath, [...entry, from, to]);
	await copy(source, backup);
	await assert.rejects(copy(source, backup), /EEXIST/);
	await copy(backup, restored);

	const recovered = new DatabaseSync(restored, { readOnly: true });
	try {
		assert.equal(recovered.prepare('SELECT name FROM drafts').get()?.name, 'Rehearsal');
	} finally {
		recovered.close();
	}
});
