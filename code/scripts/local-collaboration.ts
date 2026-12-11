import { randomUUID, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Server } from '@hocuspocus/server';
import { z } from 'zod';
import * as Y from 'yjs';
import { VerseDraft } from '../src/lib/collaboration/verseDraft';
import type { LocalDraft } from '../src/lib/collaboration/localDraft';

const secret = process.env.COLLABORATION_LOCAL_SECRET;
const origin = process.env.COLLABORATION_LOCAL_ORIGIN;
const port = Number(process.env.COLLABORATION_LOCAL_PORT ?? 4176);
if (!secret || !origin || !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) {
	throw new Error('Set COLLABORATION_LOCAL_SECRET and a loopback COLLABORATION_LOCAL_ORIGIN.');
}

const db = new DatabaseSync(process.env.COLLABORATION_LOCAL_DB ?? '.collaboration.sqlite');
db.exec(`
	CREATE TABLE IF NOT EXISTS drafts (
		id TEXT PRIMARY KEY,
		owner TEXT NOT NULL,
		source TEXT NOT NULL,
		name TEXT NOT NULL,
		lastEdited TEXT NOT NULL,
		token TEXT NOT NULL,
		state BLOB NOT NULL,
		UNIQUE(owner, source)
	)
`);
const columns = 'id, name, lastEdited, token';
const bySource = db.prepare(`SELECT ${columns} FROM drafts WHERE owner = ? AND source = ?`);
const byOwner = db.prepare(`SELECT ${columns} FROM drafts WHERE owner = ?`);
const byId = db.prepare('SELECT token, state FROM drafts WHERE id = ?');
const insert = db.prepare('INSERT INTO drafts VALUES (?, ?, ?, ?, ?, ?, ?)');
const save = db.prepare('UPDATE drafts SET name = ?, lastEdited = ?, state = ? WHERE id = ?');
const seedInput = z.object({
	source: z.string().min(1).max(256),
	name: z.string().trim().min(1).max(128),
	verses: z
		.array(
			z.object({
				reference: z.string().min(1).max(128),
				translation: z.string().min(1).max(32)
			})
		)
		.max(500)
});

function matches(received: string | undefined, expected: string) {
	const left = Buffer.from(received ?? '');
	const right = Buffer.from(expected);
	return left.length === right.length && timingSafeEqual(left, right);
}

const server = new Server({
	address: '127.0.0.1',
	port,
	debounce: 0,
	maxDebounce: 0,
	async onUpgrade({ request, socket }) {
		if (request.headers.origin === origin) return;
		socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
		throw null;
	},
	async onAuthenticate({ documentName, token }) {
		const row = byId.get(documentName);
		if (!row || !matches(token, row.token as string)) throw new Error('Draft access denied.');
	},
	async onLoadDocument({ documentName, document }) {
		const row = byId.get(documentName);
		if (!row) throw new Error('Draft does not exist.');
		Y.applyUpdate(document, row.state as Uint8Array);
	},
	async beforeSync({ type, payload }) {
		if (type !== 0 && payload.byteLength > 128 * 1024)
			throw new Error('Draft update is too large.');
	},
	async onStoreDocument({ documentName, document }) {
		save.run(
			new VerseDraft(document).name,
			new Date().toISOString(),
			Y.encodeStateAsUpdate(document),
			documentName
		);
	},
	async onRequest({ request, response }) {
		const send = (status: number, data: unknown) => {
			response.writeHead(status, {
				'Content-Type': 'application/json',
				'Cache-Control': 'no-store'
			});
			response.end(JSON.stringify(data));
		};
		const owner = request.headers['x-local-draft-owner'];
		if (
			!matches(request.headers.authorization, `Bearer ${secret}`) ||
			typeof owner !== 'string' ||
			!owner
		) {
			send(403, {});
		} else if (request.url !== '/drafts') {
			send(404, {});
		} else if (request.method === 'GET') {
			send(200, byOwner.all(owner));
		} else if (request.method === 'POST') {
			try {
				const chunks: Buffer[] = [];
				let size = 0;
				for await (const chunk of request) {
					size += chunk.length;
					if (size > 128 * 1024) break;
					chunks.push(chunk);
				}
				const { source, name, verses } = seedInput.parse(
					JSON.parse(Buffer.concat(chunks).toString())
				);
				let draft = bySource.get(owner, source) as LocalDraft | undefined;
				if (!draft) {
					draft = {
						id: randomUUID(),
						name,
						lastEdited: new Date().toISOString(),
						token: randomUUID()
					};
					const doc = new Y.Doc();
					try {
						new VerseDraft(doc).seed(name, verses);
						insert.run(
							draft.id,
							owner,
							source,
							name,
							draft.lastEdited,
							draft.token,
							Y.encodeStateAsUpdate(doc)
						);
					} finally {
						doc.destroy();
					}
				}
				send(200, draft);
			} catch {
				send(400, { message: 'Could not seed the shared draft.' });
			}
		} else {
			send(405, {});
		}
		throw null;
	}
});

await server.listen();
