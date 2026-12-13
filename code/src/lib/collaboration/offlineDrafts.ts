import * as Y from 'yjs';
import type { LocalDraft } from './localDraft';

export const localAccountKey = 'wcf-draft-account';
export const selectedDraftKey = (account: string) => `wcf-selected-draft:${account}`;
const database = 'wcf-collaboration';
const store = 'drafts';

type Record = {
	key: string;
	account: string;
	draft: LocalDraft;
	state: Uint8Array;
	pending: boolean;
};

function transaction<T>(
	mode: IDBTransactionMode,
	action: (data: IDBObjectStore, result: (value: T) => void) => void
) {
	return new Promise<T>((resolve, reject) => {
		const opening = indexedDB.open(database, 1);
		opening.onupgradeneeded = () => opening.result.createObjectStore(store, { keyPath: 'key' });
		opening.onerror = () => reject(opening.error);
		opening.onsuccess = () => {
			const db = opening.result;
			const tx = db.transaction(store, mode);
			let value: T;
			tx.oncomplete = () => {
				db.close();
				resolve(value);
			};
			tx.onabort = tx.onerror = () => {
				db.close();
				reject(tx.error);
			};
			action(tx.objectStore(store), (result) => {
				value = result;
			});
		};
	});
}

const keyFor = (account: string, id: string) => JSON.stringify([account, id]);

export function readCachedDraft(account: string, id: string) {
	return transaction<Record | undefined>('readonly', (data, result) => {
		const read = data.get(keyFor(account, id));
		read.onsuccess = () => result(read.result);
	});
}

export function readCachedDrafts(account: string) {
	return transaction<Record[]>('readonly', (data, result) => {
		const read = data.getAll();
		read.onsuccess = () => result(read.result.filter((row: Record) => row.account === account));
	});
}

export function saveCachedDraft(
	account: string,
	draft: LocalDraft,
	state: Uint8Array,
	pending: boolean
) {
	return transaction<void>('readwrite', (data, result) => {
		const key = keyFor(account, draft.id);
		const read = data.get(key);
		read.onsuccess = () => {
			if (localStorage.getItem(localAccountKey) !== account) return;
			const previous: Record | undefined = read.result;
			const merged = previous ? Y.mergeUpdates([state, previous.state]) : state;
			data.put({ key, account, draft, state: merged, pending } satisfies Record);
			result(undefined);
		};
	});
}

export function forgetDraft(account: string, id: string) {
	return transaction<void>('readwrite', (data) => {
		data.delete(keyFor(account, id));
	});
}

export function clearDrafts() {
	return transaction<void>('readwrite', (data) => {
		data.clear();
	});
}
