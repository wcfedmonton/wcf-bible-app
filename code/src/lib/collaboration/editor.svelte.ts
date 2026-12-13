import { HocuspocusProvider } from '@hocuspocus/provider';
import { SvelteDate, SvelteMap } from 'svelte/reactivity';
import * as Y from 'yjs';
import { fetchVerse } from '$lib/bible/chapterServices';
import { Verse } from '$lib/Verse';
import { VerseSet } from '$lib/VerseSet';
import { getDate } from '$lib/utils';
import type { LocalDraft } from './localDraft';
import { readCachedDraft, saveCachedDraft, forgetDraft } from './offlineDrafts';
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
	private loaded = $state(false);
	private backup = $state(false);
	private readyToPublish = $state(false);
	status = $state('');

	register(draft: LocalDraft) {
		this.rooms[draft.id] = draft;
		return new VerseSet(draft.id, draft.name, getDate(new SvelteDate(draft.lastEdited)), []);
	}

	isDraft(id: string) {
		return Object.hasOwn(this.rooms, id);
	}

	canEdit(id: string) {
		return this.sessionId === id && (this.connected || (this.loaded && this.backup));
	}

	isOwner(id: string) {
		return this.rooms[id]?.role === 'owner';
	}

	canSearch(id: string) {
		return this.sessionId === id && this.connected;
	}

	canPublish(id: string) {
		return this.isOwner(id) && this.canSearch(id) && this.readyToPublish;
	}

	forget(id: string, account: string) {
		delete this.rooms[id];
		void forgetDraft(account, id).catch(() => {});
	}

	connect(
		id: string,
		url: string,
		account: string,
		render: (set: VerseSet) => void,
		onDenied: () => void
	) {
		const room = this.rooms[id];
		if (!room) return;
		const doc = new Y.Doc();
		const model = new VerseDraft(doc);
		const texts = new SvelteMap<string, string | null>();
		const requests = new AbortController();
		let online = false;
		let disposed = false;
		let pending = false;
		let localSaved = false;
		let revision = 0;
		let confirmation: string | undefined;
		let saveFailed = false;
		let saveRetry: ReturnType<typeof setTimeout> | undefined;
		let provider: HocuspocusProvider | undefined;
		let lastEdited = room.lastEdited;
		this.active = { id, draft: model };
		this.sessionId = id;
		this.status = 'Connecting…';

		const refresh = () => {
			if (disposed || !this.loaded) return;
			const rows = model.verses.map(({ id: entryId, reference, translation }, index) => {
				const key = JSON.stringify([reference, translation]);
				if (this.connected && !texts.has(key)) {
					texts.set(key, null);
					void fetchVerse(reference, translation, requests.signal)
						.then((verse) =>
							texts.set(
								key,
								verse?.translation === translation ? verse.text : 'Verse text unavailable.'
							)
						)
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
			render(new VerseSet(id, model.name, getDate(new SvelteDate(lastEdited)), rows));
		};

		const updateStatus = () => {
			if (disposed) return;
			this.readyToPublish = online && this.connected && !pending && !provider?.hasUnsyncedChanges;
			if (!this.connected || !online) {
				this.status = this.loaded
					? localSaved
						? 'Offline · Edits saved on this device'
						: 'Offline · Saving on this device…'
					: 'Connecting…';
				return;
			}
			const count = Array.from(provider?.awareness?.getStates().values() ?? []).filter(
				(state) => state.editing
			).length;
			this.status = saveFailed
				? 'Could not save to server'
				: pending || provider?.hasUnsyncedChanges
					? 'Syncing…'
					: `Shared · ${count} editing`;
			if (pending && !confirmation && !provider?.hasUnsyncedChanges && !saveFailed && provider) {
				confirmation = crypto.randomUUID();
				provider.sendStateless(`save:${confirmation}`);
			}
		};

		const persist = async () => {
			const current = revision;
			localSaved = false;
			updateStatus();
			try {
				await saveCachedDraft(
					account,
					{ ...room, name: model.name, lastEdited },
					Y.encodeStateAsUpdate(doc),
					pending
				);
				if (!disposed && current === revision) {
					this.backup = true;
					localSaved = true;
					updateStatus();
				}
			} catch {
				if (!disposed && current === revision && !this.connected) {
					this.status = 'Offline · Could not save on this device';
				}
			}
		};

		const deny = () => {
			if (disposed) return;
			this.forget(id, account);
			onDenied();
		};

		void readCachedDraft(account, id)
			.catch(() => undefined)
			.then((cached) => {
				if (disposed) return;
				if (cached) {
					Y.applyUpdate(doc, cached.state);
					this.loaded = this.backup = localSaved = true;
					pending = cached.pending;
					lastEdited = cached.draft.lastEdited;
					refresh();
					updateStatus();
				}

				doc.on('update', (_update, origin) => {
					if (!this.loaded) return;
					revision++;
					if (origin !== provider) {
						pending = true;
						this.readyToPublish = false;
						saveFailed = false;
						confirmation = undefined;
					}
					lastEdited = new SvelteDate().toISOString();
					// The provider tracks this update later in the same Yjs event.
					// Request the server save only after its unsynced counter reflects it.
					queueMicrotask(() => {
						if (!disposed) void persist();
					});
					refresh();
				});

				provider = new HocuspocusProvider({
					url,
					name: id,
					document: doc,
					token: async () => {
						const response = await fetch(`/api/local-drafts/${id}/ticket`, {
							cache: 'no-store',
							signal: requests.signal
						});
						if (response.status === 403 || response.status === 404) deny();
						if (!response.ok) throw new Error('Could not connect to shared draft.');
						return (await response.json()).token;
					},
					onStatus: ({ status }) => {
						online = status === 'connected';
						if (!online) {
							this.connected = false;
							confirmation = undefined;
							saveFailed = false;
						}
						updateStatus();
					},
					onSynced: ({ state }) => {
						this.connected = state;
						if (state) {
							this.loaded = true;
							refresh();
							void persist();
						}
						updateStatus();
					},
					onAwarenessChange: updateStatus,
					onUnsyncedChanges: updateStatus,
					onStateless: ({ payload }) => {
						if (payload === 'access-ended') {
							deny();
							return;
						}
						if (confirmation && payload === `saved:${confirmation}`) {
							pending = false;
							confirmation = undefined;
							void persist();
						} else if (confirmation && payload === `failed:${confirmation}`) {
							confirmation = undefined;
							saveFailed = true;
							clearTimeout(saveRetry);
							saveRetry = setTimeout(() => {
								saveFailed = false;
								updateStatus();
							}, 2000);
						}
						updateStatus();
					},
					onAuthenticationFailed: () => {
						// A transient ticket fetch failure can be retried on reconnection.
						this.connected = false;
						updateStatus();
					}
				});
				provider.setAwarenessField('editing', true);
			});

		return () => {
			disposed = true;
			clearTimeout(saveRetry);
			requests.abort();
			provider?.destroy();
			doc.destroy();
			this.active = undefined;
			this.sessionId = '';
			this.connected = this.loaded = this.backup = false;
			this.readyToPublish = false;
			this.status = '';
		};
	}
	add(id: string, verse: DraftVerse) {
		if (this.active?.id === id && this.canSearch(id)) this.active.draft.add(verse);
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
