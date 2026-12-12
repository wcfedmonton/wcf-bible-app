import type { Verse } from './Verse';
import { requestSetMutation } from '$lib/setMutations';
import { getDate } from '$lib/utils';
import { isLocalPublishedSet } from '$lib/collaboration/publishedSet';

export class VerseSet {
	id: string;
	name: string;
	lastEdited: string;
	verses: Verse[];

	constructor(id: string, name: string, lastEdited: string, verses: Verse[]) {
		this.id = id;
		this.name = name;
		this.lastEdited = lastEdited;
		this.verses = verses;
	}

	async saveVerseSet(newName = this.name) {
		const lastEdited = getDate();
		await requestSetMutation(
			'/api/sets',
			'POST',
			{ id: this.id, name: newName, lastEdited },
			'VerseSets'
		);
		this.name = newName;
		this.lastEdited = lastEdited;
	}

	async delete(atomic = false) {
		if (atomic || isLocalPublishedSet(this.id)) {
			await this.deleteMetadata(atomic);
			return;
		}
		const removals = await Promise.allSettled(this.verses.map((verse) => verse.deleteFromSet()));
		try {
			if (removals.some((result) => result.status === 'rejected')) {
				throw new Error('Some verses could not be removed.');
			}
			await this.deleteMetadata();
		} catch (error) {
			await Promise.allSettled(this.verses.map((verse) => verse.saveVerse()));
			throw error;
		}
	}

	async deleteMetadata(wholeSet = false) {
		await requestSetMutation(
			`/api/sets/${encodeURIComponent(this.id)}`,
			'DELETE',
			{ id: this.id, ...(wholeSet ? { wholeSet: true } : {}) },
			'VerseSets'
		);
	}
}
