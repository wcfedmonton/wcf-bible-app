import { HocuspocusProvider } from '@hocuspocus/provider';
import * as Y from 'yjs';
import { fetchVerse } from '$lib/bible/chapterServices';
import { Verse } from '$lib/Verse';
import { VerseSet } from '$lib/VerseSet';
import type { LocalDraft } from './localDraft';
import { VerseDraft, type DraftVerse } from './verseDraft';

export const draftEditorContext = Symbol('draftEditor');

export class DraftVerseRow extends Verse {
	constructor(
		data: ConstructorParameters<typeof Verse>[0],
		readonly entryId: string
	) {
		super(data);
	}
}

export class DraftEditor {
	private rooms = $state<Record<string, LocalDraft>>({});
	private active: { id: string; draft: VerseDraft } | undefined;
	private connected = $state(false);
	private sessionId = $state('');
	status = $state('');

	register(draft: LocalDraft) {
		this.rooms[draft.id] = draft;
		return new VerseSet(draft.id, draft.name, new Date(draft.lastEdited).toDateString(), []);
	}

	isDraft(id: string) {
		return Object.hasOwn(this.rooms, id);
	}

	canEdit(id: string) {
		return this.sessionId === id && this.connected;
	}

	connect(id: string, url: string, render: (set: VerseSet) => void) {
		const room = this.rooms[id];
		if (!room) return;
		const doc = new Y.Doc();
		const model = new VerseDraft(doc);
		const texts = new Map<string, string | null>();
		const requests = new AbortController();
		let synced = false;
		let online = false;
		let disposed = false;
		let lastEdited = new Date(room.lastEdited).toDateString();
		this.active = { id, draft: model };
		this.sessionId = id;
		this.status = 'Connecting…';

		const refresh = () => {
			if (disposed || !synced) return;
			const rows = model.verses.map(({ id: entryId, reference, translation }, index) => {
				const key = JSON.stringify([reference, translation]);
				if (!texts.has(key)) {
					texts.set(key, null);
					void fetchVerse(reference, translation, requests.signal)
						.then((verse) => {
							texts.set(
								key,
								verse?.translation === translation ? verse.text : 'Verse text unavailable.'
							);
						})
						.catch(() => texts.set(key, 'Verse text unavailable.'))
						.then(refresh);
				}
				return new DraftVerseRow(
					{
						verseSetId: id,
						verseReference: reference,
						translation,
						orderId: index + 1,
						text: texts.get(key) ?? ''
					},
					entryId
				);
			});
			render(new VerseSet(id, model.name, lastEdited, rows));
		};
		let provider: HocuspocusProvider | undefined;
		const updateStatus = () => {
			if (!provider || disposed || !online || !this.connected) return;
			const editorCount = Array.from(provider.awareness?.getStates().values() ?? []).filter(
				(state) => state.editing
			).length;
			this.status = provider.hasUnsyncedChanges ? 'Syncing…' : `Shared · ${editorCount} editing`;
		};
		const connection = new HocuspocusProvider({
			url,
			name: id,
			document: doc,
			token: room.token,
			onStatus: ({ status }) => {
				online = status === 'connected';
				if (!online) {
					this.connected = false;
					this.status = synced ? 'Disconnected' : 'Connecting…';
				}
			},
			onSynced: ({ state }) => {
				this.connected = state;
				if (state) {
					synced = true;
					refresh();
					updateStatus();
				}
			},
			onAwarenessChange: () => updateStatus(),
			onUnsyncedChanges: () => updateStatus(),
			onAuthenticationFailed: () => {
				this.connected = false;
				this.status = 'Shared draft unavailable';
			}
		});
		provider = connection;
		connection.setAwarenessField('editing', true);
		doc.on('update', () => {
			if (synced) lastEdited = new Date().toDateString();
			refresh();
		});

		return () => {
			disposed = true;
			requests.abort();
			connection.destroy();
			doc.destroy();
			this.active = undefined;
			this.sessionId = '';
			this.connected = false;
			this.status = '';
		};
	}

	add(id: string, verse: DraftVerse) {
		if (this.active?.id === id && this.canEdit(id)) this.active.draft.add(verse);
	}

	rename(id: string, name: string) {
		if (this.active?.id === id && this.canEdit(id)) this.active.draft.rename(name);
	}

	move(id: string, entryId: string, offset: number) {
		if (this.active?.id !== id || !this.canEdit(id)) return;
		const draft = this.active.draft;
		const entries = draft.verses;
		const index = entries.findIndex((entry) => entry.id === entryId);
		if (index < 0 || !entries[index + offset]) return;
		draft.move(entryId, entries[index + (offset < 0 ? -1 : 2)]?.id);
	}

	remove(id: string, entryId: string) {
		if (this.active?.id === id && this.canEdit(id)) this.active.draft.remove(entryId);
	}
}
