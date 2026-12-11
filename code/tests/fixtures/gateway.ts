import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Verse, VerseSet } from '../../src/lib/utils';

type Fixture = {
	sets: VerseSet[];
	failRead?: boolean;
	failCreateWith?: number;
	enforceAccess?: boolean;
	failVerseWriteAt?: number;
	writes: number;
};

export function createGatewayFixture() {
	const users = new Map<string, Fixture>();

	function canAccess(fixture: Fixture, authorization?: string) {
		if (!fixture.enforceAccess) return true;
		if (!authorization?.startsWith('fixture.')) return false;
		const { sub } = JSON.parse(Buffer.from(authorization.split('.')[1], 'base64').toString('utf8'));
		return users.get(sub) === fixture;
	}

	function fixtureForSet(id: string) {
		return [...users.values()].find(({ sets }) => sets.some((set) => set.id === id));
	}

	return async (request: IncomingMessage, response: ServerResponse) => {
		const send = (status: number, data: unknown) => {
			response.writeHead(status, { 'Content-Type': 'application/json' });
			response.end(JSON.stringify(data));
		};

		const [, , , resource, id, child] = (request.url ?? '').split('/');
		if (resource === 'users' && child === 'sets' && request.method === 'GET') {
			if (users.get(id)?.failRead) {
				response.writeHead(503, { 'Content-Type': 'text/plain' });
				response.end('Fixture gateway unavailable');
				return;
			}
			const defaultSets = [
				{ id: 'test-set', name: 'Fixture set', lastEdited: 'Dec 10, 2026', verses: [] }
			];
			const fixture = users.get(id);
			if (fixture && !canAccess(fixture, request.headers.authorization)) {
				send(403, { message: 'Fixture access denied' });
				return;
			}
			send(200, fixture?.sets ?? (id === 'test-user' ? defaultSets : []));
			return;
		}

		request.setEncoding('utf8');
		let raw = '';
		for await (const chunk of request) raw += chunk;

		if (resource === 'fixture' && request.method === 'POST') {
			users.set(id, { ...JSON.parse(raw), writes: 0 });
			send(201, {});
			return;
		}

		if (resource === 'sets' && !id && request.method === 'POST') {
			const { item } = JSON.parse(raw) as { item: Omit<VerseSet, 'verses'> & { userId: string } };
			const fixture = users.get(item.userId);
			if (!fixture) return send(404, {});
			if (fixture.failCreateWith)
				return send(fixture.failCreateWith, { message: 'Fixture write rejected' });

			const existing = fixture.sets.find((set) => set.id === item.id);
			if (existing) {
				existing.name = item.name;
				existing.lastEdited = item.lastEdited;
			} else {
				fixture.sets.push({
					id: item.id,
					name: item.name,
					lastEdited: item.lastEdited,
					verses: []
				});
			}
			send(201, {});
			return;
		}

		const fixture = fixtureForSet(id);
		const set = fixture?.sets.find((set) => set.id === id);
		if (!fixture || !set) return send(404, {});
		if (!canAccess(fixture, request.headers.authorization)) {
			return send(403, { message: 'Fixture access denied' });
		}

		if (resource === 'sets' && !child && request.method === 'DELETE') {
			fixture.sets = fixture.sets.filter((entry) => entry.id !== id);
			send(200, {});
			return;
		}

		if (resource === 'sets' && child === 'verses') {
			const { item } = JSON.parse(raw) as { item: Verse };

			if (request.method === 'POST') {
				if (++fixture.writes === fixture.failVerseWriteAt) {
					send(503, { message: 'Fixture verse write rejected' });
					return;
				}
				// The gateway models upserts keyed by set ID and order ID.
				set.verses = [...set.verses.filter((verse) => verse.orderId !== item.orderId), item];
				set.verses.sort((left, right) => left.orderId - right.orderId);
				send(200, {});
				return;
			}

			if (request.method === 'DELETE') {
				set.verses = set.verses.filter((verse) => verse.orderId !== item.orderId);
				send(200, {});
				return;
			}
		}

		send(404, {});
	};
}
