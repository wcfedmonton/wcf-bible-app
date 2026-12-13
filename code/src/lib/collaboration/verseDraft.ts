import { generateKeyBetween } from 'fractional-indexing';
import * as Y from 'yjs';

export type DraftVerse = { reference: string; translation: string };
type PositionPart = { rank: string; tie: string };
type Position = readonly PositionPart[];
type DraftEntry = DraftVerse & { id: string; position: Position };

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function comparePositions(a: Position, b: Position) {
	for (let i = 0; i < Math.min(a.length, b.length); i++) {
		const order = compare(a[i].rank, b[i].rank) || compare(a[i].tie, b[i].tie);
		if (order) return order;
	}
	return a.length - b.length;
}

function positionBetween(left: Position, right: Position | undefined, tie: string): Position {
	let i = 0;
	while (i < left.length && right?.[i]?.rank === left[i].rank && right[i].tie === left[i].tie) {
		i++;
	}

	const lower = left[i];
	const upper = right?.[i];
	if (lower && lower.rank === upper?.rank) {
		// Both neighbors were inserted into the same gap. Extending the lower key
		// stays below the upper key because the earlier tie already orders them.
		return [...left, { rank: generateKeyBetween(null, null), tie }];
	}

	return [
		...left.slice(0, i),
		{ rank: generateKeyBetween(lower?.rank ?? null, upper?.rank ?? null), tie }
	];
}

export class VerseDraft {
	private readonly metadata: Y.Map<string>;
	private readonly rows: Y.Map<Y.Map<DraftVerse | Position>>;

	constructor(
		private readonly doc: Y.Doc,
		private readonly newId: () => string = () => globalThis.crypto.randomUUID()
	) {
		this.metadata = doc.getMap('metadata');
		this.rows = doc.getMap('verses');
	}

	get name() {
		return this.metadata.get('name') ?? '';
	}

	get verses(): (DraftVerse & { id: string })[] {
		return this.orderedEntries().map(({ id, reference, translation }) => ({
			id,
			reference,
			translation
		}));
	}

	seed(name: string, verses: readonly DraftVerse[]) {
		if (this.metadata.has('schemaVersion')) {
			throw new Error('The draft has already been seeded.');
		}

		this.doc.transact(() => {
			this.metadata.set('schemaVersion', '1');
			this.rename(name);
			let left: Position = [];
			for (const verse of verses) {
				const id = this.newId();
				const position = positionBetween(left, undefined, id);
				this.insert(id, verse, position);
				left = position;
			}
		});
	}

	rename(name: string) {
		this.metadata.set('name', name);
	}

	add(verse: DraftVerse, beforeId?: string) {
		const id = this.newId();
		this.insert(id, verse, this.positionFor(this.orderedEntries(), beforeId, id));
		return id;
	}

	move(id: string, beforeId?: string) {
		const row = this.rows.get(id);
		if (!row || id === beforeId) return;
		const entries = this.orderedEntries().filter((entry) => entry.id !== id);
		row.set('position', this.positionFor(entries, beforeId, this.newId()));
	}

	remove(id: string) {
		this.rows.delete(id);
	}

	private orderedEntries(): DraftEntry[] {
		return Array.from(this.rows, ([id, row]) => ({
			id,
			...(row.get('verse') as DraftVerse),
			position: row.get('position') as Position
		})).sort((a, b) => comparePositions(a.position, b.position) || compare(a.id, b.id));
	}

	private positionFor(entries: DraftEntry[], beforeId: string | undefined, tie: string) {
		const index =
			beforeId === undefined ? entries.length : entries.findIndex(({ id }) => id === beforeId);
		if (index < 0) throw new Error('The target verse is no longer in the draft.');
		return positionBetween(entries[index - 1]?.position ?? [], entries[index]?.position, tie);
	}

	private insert(id: string, { reference, translation }: DraftVerse, position: Position) {
		const row = new Y.Map<DraftVerse | Position>();
		row.set('verse', { reference, translation });
		row.set('position', position);
		this.rows.set(id, row);
	}
}
