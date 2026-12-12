import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Verse, VerseSet } from '../src/lib/utils';
import type { DraftVerse } from '../src/lib/collaboration/verseDraft';

export function publicationStore(db: DatabaseSync) {
	db.exec(`
		CREATE TABLE IF NOT EXISTS publications (
			id TEXT PRIMARY KEY,
			owner TEXT NOT NULL,
			draft TEXT NOT NULL,
			requestKey TEXT NOT NULL,
			name TEXT NOT NULL,
			refs TEXT NOT NULL,
			visibleSet TEXT,
			deleted INTEGER NOT NULL DEFAULT 0,
			UNIQUE(owner, draft, requestKey)
		)
	`);
	const find = db.prepare(
		'SELECT id, name, refs, visibleSet, deleted FROM publications WHERE owner = ? AND draft = ? AND requestKey = ?'
	);
	const create = db.prepare(
		'INSERT INTO publications (id, owner, draft, requestKey, name, refs) VALUES (?, ?, ?, ?, ?, ?)'
	);
	const finish = db.prepare(`UPDATE publications SET visibleSet = ?
		WHERE id = ? AND visibleSet IS NULL AND deleted = 0
		AND EXISTS (SELECT 1 FROM drafts WHERE drafts.id = publications.draft AND drafts.deleted = 0)`);
	const list = db.prepare(
		'SELECT visibleSet FROM publications WHERE owner = ? AND visibleSet IS NOT NULL AND deleted = 0'
	);
	const byId = db.prepare('SELECT owner, visibleSet, deleted FROM publications WHERE id = ?');
	const remove = db.prepare(
		"UPDATE publications SET deleted = 1, refs = '[]', visibleSet = NULL WHERE id = ? AND owner = ?"
	);
	const update = db.prepare(
		'UPDATE publications SET visibleSet = ? WHERE id = ? AND owner = ? AND deleted = 0'
	);

	return {
		find(owner: string, draft: string, key: string) {
			const row = find.get(owner, draft, key);
			if (!row) return;
			return {
				id: row.id as string,
				name: row.name as string,
				verses: JSON.parse(row.refs as string) as DraftVerse[],
				set: row.visibleSet ? (JSON.parse(row.visibleSet as string) as VerseSet) : undefined,
				deleted: row.deleted === 1
			};
		},
		begin(owner: string, draft: string, key: string, name: string, verses: DraftVerse[]) {
			const id = `published-${randomUUID()}`;
			create.run(id, owner, draft, key, name, JSON.stringify(verses));
			return { id, name, verses };
		},
		complete(set: VerseSet) {
			return finish.run(JSON.stringify(set), set.id).changes === 1;
		},
		list(owner: string): VerseSet[] {
			return list.all(owner).map(({ visibleSet }) => JSON.parse(visibleSet as string));
		},
		mutate(owner: string, id: string, method: string, item?: Partial<VerseSet> | Partial<Verse>) {
			const row = byId.get(id);
			if (!row || row.owner !== owner) return 403;
			if (method === 'DELETE' && !item) {
				remove.run(id, owner);
				return 200;
			}
			if (row.deleted || !row.visibleSet || !item) return 404;
			const set: VerseSet = JSON.parse(row.visibleSet as string);
			if ('orderId' in item) {
				set.verses = set.verses.filter((verse) => verse.orderId !== item.orderId);
				if (method === 'POST') set.verses.push(item as Verse);
				set.verses.sort((a, b) => a.orderId - b.orderId);
			} else if (method === 'POST') {
				const metadata = item as Partial<VerseSet>;
				set.name = metadata.name ?? set.name;
				set.lastEdited = metadata.lastEdited ?? set.lastEdited;
			}
			update.run(JSON.stringify(set), id, owner);
			return 200;
		}
	};
}
