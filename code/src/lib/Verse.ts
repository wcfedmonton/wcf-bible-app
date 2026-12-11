import { requestSetMutation } from '$lib/setMutations';

type VerseData = {
	text: string;
	orderId: number;
	verseSetId: string;
	translation: string;
	verseReference: string;
};

export class Verse {
	text: string;
	orderId: number;
	verseSetId: string;
	translation: string;
	verseReference: string;

	constructor(data: VerseData) {
		this.text = data.text;
		this.orderId = data.orderId;
		this.verseSetId = data.verseSetId;
		this.translation = data.translation;
		this.verseReference = data.verseReference;
	}

	async saveVerse(newOrderId = this.orderId) {
		await requestSetMutation(this.versesPath, 'POST', { ...this, orderId: newOrderId }, 'Verses');
		this.orderId = newOrderId;
	}

	async deleteFromSet() {
		await requestSetMutation(
			this.versesPath,
			'DELETE',
			{
				orderId: this.orderId,
				verseSetId: this.verseSetId
			},
			'Verses'
		);
	}

	private get versesPath() {
		return `/api/sets/${encodeURIComponent(this.verseSetId)}/verses`;
	}
}
