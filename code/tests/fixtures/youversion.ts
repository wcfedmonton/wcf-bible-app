import { setTimeout as delay } from 'node:timers/promises';
import { getRequestEvent } from '$app/server';

export class ApiClient {}

export class BibleClient {
	async getPassage(_bibleId: number, id: string) {
		const mode = getRequestEvent().cookies.get('fixture-bible');
		if (mode === 'unavailable' || (mode === 'missing-one' && id.endsWith('.2'))) {
			throw Object.assign(new Error('Fixture passage is unavailable'), {
				status: mode === 'unavailable' ? 503 : 404
			});
		}
		if (mode === 'slow-one' && id.endsWith('.2')) await delay(6_500);
		return { id, content: `Initial fixture verse ${id}` };
	}
}
