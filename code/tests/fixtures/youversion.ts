export class ApiClient {}

export class BibleClient {
	async getPassage(_bibleId: number, id: string) {
		return { id, content: `Initial fixture verse ${id}` };
	}
}
