import { open, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

/** Make a consistent SQLite copy without replacing an existing database. */
export async function backupCollaboration(source: string, destination: string) {
	const db = new DatabaseSync(source, { readOnly: true });
	let reserved = false;
	try {
		const handle = await open(destination, 'wx', 0o600);
		reserved = true;
		await handle.close();
		await backup(db, destination);

		const copy = new DatabaseSync(destination, { readOnly: true });
		try {
			const checks = copy.prepare('PRAGMA quick_check').all();
			if (checks.length !== 1 || checks[0]?.quick_check !== 'ok') {
				throw new Error('The copied database failed SQLite quick_check.');
			}
		} finally {
			copy.close();
		}
	} catch (error) {
		if (reserved) await unlink(destination);
		throw error;
	} finally {
		db.close();
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	const [source, destination] = process.argv.slice(2);
	if (!source || !destination) {
		console.error(
			'Usage: node --import tsx scripts/backup-collaboration.ts SOURCE NEW_DESTINATION'
		);
		process.exitCode = 1;
	} else {
		await backupCollaboration(source, destination);
		console.log('SQLite copy verified.');
	}
}
