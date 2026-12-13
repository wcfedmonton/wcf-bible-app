import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { isAbsolute } from 'node:path';
import { Server } from '@hocuspocus/server';
import { z } from 'zod';
import * as Y from 'yjs';
import { VerseDraft } from '../src/lib/collaboration/verseDraft';
import { normalizeDraftEmail } from '../src/lib/collaboration/localDraft';
import { isLocalPublishedSet } from '../src/lib/collaboration/publishedSet';
import { publicationStore } from './publication-store';
import {
	validateDraftRevision,
	validateDraftUpdate
} from '../src/lib/collaboration/validateDraftUpdate';
import { hostedAppOrigin, validHostedSecret } from '../src/lib/collaboration/transportConfig';

const hosted = process.env.COLLABORATION_SERVICE_MODE === 'hosted';
const secret = hosted
	? process.env.COLLABORATION_HOSTED_SECRET
	: process.env.COLLABORATION_LOCAL_SECRET;
const origin = hosted
	? hostedAppOrigin(process.env.COLLABORATION_APP_ORIGIN)
	: process.env.COLLABORATION_LOCAL_ORIGIN;
const port = Number(
	(hosted ? process.env.COLLABORATION_SERVICE_PORT : process.env.COLLABORATION_LOCAL_PORT) ?? 4176
);
const address = hosted ? (process.env.COLLABORATION_SERVICE_BIND ?? '127.0.0.1') : '127.0.0.1';
const database = hosted
	? (process.env.COLLABORATION_SERVICE_DB ?? '')
	: (process.env.COLLABORATION_LOCAL_DB ?? '.collaboration.sqlite');
if (
	hosted &&
	(!validHostedSecret(secret) ||
		!origin ||
		!isAbsolute(database) ||
		!['127.0.0.1', '0.0.0.0'].includes(address))
) {
	throw new Error(
		'Hosted sync requires an HTTPS app origin, a random control secret and an absolute database path.'
	);
}
if (!Number.isInteger(port) || port < 1 || port > 65535)
	throw new Error('Invalid collaboration port.');
if (!secret || !origin || (!hosted && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin))) {
	throw new Error('Set COLLABORATION_LOCAL_SECRET and a loopback COLLABORATION_LOCAL_ORIGIN.');
}
const signingKey = secret;
const enabled =
	(hosted ? process.env.COLLABORATION_SERVICE_ENABLED : process.env.COLLABORATION_LOCAL_ENABLED) !==
	'0';
const logRequests =
	(hosted ? process.env.COLLABORATION_SERVICE_LOG : process.env.COLLABORATION_LOCAL_LOG) === '1';
const db = new DatabaseSync(database);
db.exec(`
	PRAGMA foreign_keys = ON;
	CREATE TABLE IF NOT EXISTS drafts (
		id TEXT PRIMARY KEY, owner TEXT NOT NULL, source TEXT NOT NULL, name TEXT NOT NULL,
		lastEdited TEXT NOT NULL, token TEXT NOT NULL, state BLOB NOT NULL,
		UNIQUE(owner, source)
	);
	CREATE TABLE IF NOT EXISTS grants (
		draft TEXT NOT NULL REFERENCES drafts(id), email TEXT NOT NULL, version TEXT NOT NULL,
		PRIMARY KEY(draft, email)
	);
`);
if (
	!db
		.prepare('PRAGMA table_info(drafts)')
		.all()
		.some(({ name }) => name === 'deleted')
) {
	db.exec(
		"ALTER TABLE drafts ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0; ALTER TABLE drafts ADD COLUMN ownerEmail TEXT NOT NULL DEFAULT ''"
	);
}
const columns = 'id, name, lastEdited';
const ownedSource = db.prepare(
	`SELECT ${columns} FROM drafts WHERE owner = ? AND source = ? AND deleted = 0`
);
const visible = db.prepare(`
	SELECT ${columns}, CASE WHEN owner = ? THEN 'owner' ELSE 'editor' END AS role
	FROM drafts WHERE deleted = 0 AND (owner = ? OR id IN (SELECT draft FROM grants WHERE email = ?))
`);
const byId = db.prepare('SELECT owner, ownerEmail, state FROM drafts WHERE id = ? AND deleted = 0');
const deletionTarget = db.prepare('SELECT owner FROM drafts WHERE id = ?');
const tombstone = db.prepare(
	"UPDATE drafts SET deleted = 1, source = 'deleted:' || id, state = X'' WHERE id = ? AND deleted = 0"
);
const clearGrants = db.prepare('DELETE FROM grants WHERE draft = ?');
const updateOwner = db.prepare(
	'UPDATE drafts SET ownerEmail = ? WHERE owner = ? AND ownerEmail <> ? AND deleted = 0'
);
const grants = db.prepare('SELECT email FROM grants WHERE draft = ? ORDER BY email');
const grant = db.prepare('SELECT version FROM grants WHERE draft = ? AND email = ?');
const addGrant = db.prepare('INSERT OR IGNORE INTO grants VALUES (?, ?, ?)');
const removeGrant = db.prepare('DELETE FROM grants WHERE draft = ? AND email = ?');
const addDraft = db.prepare(`
	INSERT INTO drafts (id, owner, source, name, lastEdited, token, state, ownerEmail)
	VALUES (?, ?, ?, ?, ?, '', ?, ?)
`);
const save = db.prepare(
	'UPDATE drafts SET name = ?, lastEdited = ?, state = ? WHERE id = ? AND deleted = 0'
);
const publications = publicationStore(db);
const messageTurns = new WeakMap<Y.Doc, Promise<void>>();
const releaseMessage = new WeakMap<object, () => void>();

const emailSchema = z.string().transform(normalizeDraftEmail).pipe(z.string().email().max(254));
const seedInput = z.object({
	source: z.string().min(1).max(256),
	name: z.string().trim().min(1).max(128),
	email: emailSchema,
	verses: z
		.array(
			z.object({
				reference: z.string().min(1).max(128),
				translation: z.string().min(1).max(32)
			})
		)
		.max(500)
});
const ticketSchema = z.object({
	id: z.string().uuid(),
	sub: z.string(),
	email: z.string(),
	version: z.string(),
	exp: z.number()
});
type Ticket = z.infer<typeof ticketSchema>;

function matches(received: string | undefined, expected: string) {
	const left = Buffer.from(received ?? '');
	const right = Buffer.from(expected);
	return left.length === right.length && timingSafeEqual(left, right);
}

function version(id: string, sub: string, email: string) {
	const draft = byId.get(id);
	if (!draft) return;
	if (draft.owner === sub) return 'owner';
	const entry = grant.get(id, email);
	return typeof entry?.version === 'string' ? entry.version : undefined;
}

function sign(payload: string) {
	return createHmac('sha256', signingKey).update(payload).digest('base64url');
}

function persist(id: string, document: Y.Doc) {
	return (
		save.run(
			new VerseDraft(document).name,
			new Date().toISOString(),
			Y.encodeStateAsUpdate(document),
			id
		).changes > 0
	);
}

const server = new Server<Ticket>({
	address,
	port,
	debounce: 0,
	maxDebounce: 0,
	async onUpgrade({ request, socket }) {
		if (!enabled) {
			socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
			throw null;
		}
		if (request.headers.origin === origin && (!hosted || request.url === '/sync')) return;
		socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
		throw null;
	},
	async onAuthenticate({ documentName, token }) {
		const [payload, signature] = token.split('.');
		if (!matches(signature, sign(payload))) throw new Error('Draft access denied.');
		const ticket = ticketSchema.parse(JSON.parse(Buffer.from(payload, 'base64url').toString()));
		if (
			ticket.id !== documentName ||
			ticket.exp <= Date.now() ||
			version(documentName, ticket.sub, ticket.email) !== ticket.version
		) {
			throw new Error('Draft access denied.');
		}
		return ticket;
	},
	async beforeHandleMessage({ context, documentName, document, connection }) {
		// Keep validation and application in the same per-document turn.
		const previous = messageTurns.get(document);
		let release!: () => void;
		const turn = new Promise<void>((resolve) => {
			release = resolve;
		});
		messageTurns.set(document, turn);
		await previous;
		const done = () => {
			if (messageTurns.get(document) === turn) messageTurns.delete(document);
			release();
		};
		if (version(documentName, context.sub, context.email) !== context.version) {
			done();
			throw new Error('Draft access denied.');
		}
		releaseMessage.set(connection, done);
	},
	async afterHandleMessage({ connection }) {
		releaseMessage.get(connection)?.();
		releaseMessage.delete(connection);
	},
	async onLoadDocument({ documentName, document }) {
		const row = byId.get(documentName);
		if (!row) throw new Error('Draft does not exist.');
		Y.applyUpdate(document, row.state as Uint8Array);
	},
	async beforeSync({ type, payload, document }) {
		if (type === 1 || type === 2) validateDraftUpdate(document, payload);
	},
	async onStoreDocument({ documentName, document }) {
		persist(documentName, document);
	},
	async onStateless({ documentName, connection, document, payload }) {
		if (!/^save:[\w-]{1,64}$/.test(payload)) return;
		try {
			if (persist(documentName, document)) connection.sendStateless(`saved:${payload.slice(5)}`);
		} catch {
			connection.sendStateless(`failed:${payload.slice(5)}`);
		}
	},
	async onRequest({ request, response }) {
		const started = performance.now();
		const [, resource, id, action] = (request.url ?? '').split('/');
		const operation =
			resource === 'drafts'
				? ['access', 'ticket', 'publish', 'complete'].includes(action)
					? action
					: 'drafts'
				: resource === 'published'
					? 'published'
					: 'other';
		const send = (status: number, data: unknown = {}) => {
			response.writeHead(status, {
				'Content-Type': 'application/json',
				'Cache-Control': 'no-store'
			});
			response.end(JSON.stringify(data));
			if (logRequests && request.url !== '/healthz') {
				console.info(
					JSON.stringify({
						event: 'collaboration.request',
						operation,
						status,
						durationMs: Math.round(performance.now() - started),
						activeRooms: server.hocuspocus.documents.size
					})
				);
			}
		};
		if (request.url === '/healthz' && request.method === 'GET') {
			try {
				db.prepare('SELECT 1 FROM drafts LIMIT 1').get();
				send(200, { status: 'ready', collaborationEnabled: enabled });
			} catch {
				send(503, { status: 'unavailable' });
			}
			throw null;
		}
		const sub = request.headers['x-local-draft-owner'];
		const emailHeader = request.headers['x-local-draft-email'];
		const email = typeof emailHeader === 'string' ? emailHeader : '';
		if (
			!matches(request.headers.authorization, `Bearer ${signingKey}`) ||
			typeof sub !== 'string' ||
			!sub
		) {
			send(403);
			throw null;
		}
		try {
			const accountHeader = request.headers['x-local-draft-account-email'];
			const accountEmail =
				typeof accountHeader === 'string'
					? Buffer.from(accountHeader, 'base64url').toString()
					: email;
			if (enabled && accountEmail) updateOwner.run(accountEmail, sub, accountEmail);
			const method = request.method;
			if (!enabled && (resource === 'drafts' || (resource === 'published' && method !== 'GET'))) {
				send(423, { message: 'Collaboration is paused.' });
				throw null;
			}
			if (resource === 'published' && !id && method === 'GET') {
				send(200, publications.list(sub));
			} else if (resource === 'published' && isLocalPublishedSet(id ?? '') && !action) {
				if (method === 'DELETE') send(publications.mutate(sub, id, method));
				else if (method === 'POST')
					send(publications.mutate(sub, id, method, await readJson(request)));
				else send(405);
			} else if (
				resource === 'published' &&
				isLocalPublishedSet(id ?? '') &&
				action === 'verses' &&
				(method === 'POST' || method === 'DELETE')
			) {
				send(publications.mutate(sub, id, method, await readJson(request)));
			} else if (
				resource === 'drafts' &&
				id &&
				method === 'POST' &&
				(action === 'publish' || action === 'complete')
			) {
				const { key, texts } = z
					.object({
						key: z.string().uuid(),
						texts: z.array(z.string().min(1).max(16_000)).max(500).optional()
					})
					.parse(await readJson(request, 1024 * 1024));
				const prior = publications.find(sub, id, key);
				const draft = byId.get(id);
				if (prior?.deleted)
					send(410, {
						message:
							'The previously published copy was deleted. Choose Publish set again to create a new copy.'
					});
				else if (prior?.set) send(200, { set: prior.set });
				else if (!draft || draft.owner !== sub)
					send(403, { message: 'Only the owner of an existing shared draft can publish it.' });
				else if (action === 'publish') {
					if (prior) send(200, prior);
					else {
						const doc = new Y.Doc();
						try {
							try {
								Y.applyUpdate(doc, draft.state as Uint8Array);
								validateDraftRevision(doc);
							} catch {
								send(400, {
									message: 'The shared draft contains invalid data. Check it and try again.'
								});
								throw null;
							}
							const model = new VerseDraft(doc);
							const verses = model.verses.map(({ reference, translation }) => ({
								reference,
								translation
							}));
							if (!verses.length || verses.length > 500)
								send(400, { message: 'Publish a draft with 1 to 500 verses.' });
							else send(200, publications.begin(sub, id, key, model.name, verses));
						} finally {
							doc.destroy();
						}
					}
				} else if (!prior || !texts || texts.length !== prior.verses.length)
					send(400, {
						message: 'The sync service could not match the verses to the prepared draft.'
					});
				else {
					const set = {
						id: prior.id,
						name: prior.name,
						lastEdited: new Date().toISOString(),
						verses: prior.verses.map(({ reference, translation }, index) => ({
							verseReference: reference,
							translation,
							orderId: index + 1,
							verseSetId: prior.id,
							text: texts[index]
						}))
					};
					if (publications.complete(set)) send(200, { set });
					else send(409, { message: 'The publication was interrupted. Try again.' });
				}
			} else if (resource !== 'drafts') send(404);
			else if (!id && method === 'GET') send(200, visible.all(sub, sub, email));
			else if (!id && method === 'POST') {
				const { source, name, verses, email: recipient } = seedInput.parse(await readJson(request));
				if (recipient === accountEmail) {
					send(400, { message: 'The owner already has access.' });
					throw null;
				}
				const existing = ownedSource.get(sub, source);
				const draft = existing ?? { id: randomUUID(), name, lastEdited: new Date().toISOString() };
				const draftId = draft.id as string;
				const doc = new Y.Doc();
				try {
					db.exec('BEGIN');
					if (!existing) {
						new VerseDraft(doc).seed(name, verses);
						addDraft.run(
							draftId,
							sub,
							source,
							name,
							draft.lastEdited as string,
							Y.encodeStateAsUpdate(doc),
							accountEmail
						);
					}
					addGrant.run(draftId, recipient, randomUUID());
					db.exec('COMMIT');
				} catch (error) {
					db.exec('ROLLBACK');
					throw error;
				} finally {
					doc.destroy();
				}
				send(200, { ...draft, role: 'owner' });
			} else if (id && method === 'GET' && action === 'ticket') {
				const current = version(id, sub, email);
				if (!current) send(403);
				else {
					const payload = Buffer.from(
						JSON.stringify({ id, sub, email, version: current, exp: Date.now() + 60_000 })
					).toString('base64url');
					send(200, { token: `${payload}.${sign(payload)}` });
				}
			} else if (id && !action && method === 'DELETE') {
				const target = deletionTarget.get(id);
				if (!target) send(404);
				else if (target.owner !== sub) send(403);
				else {
					db.exec('BEGIN');
					try {
						tombstone.run(id);
						clearGrants.run(id);
						db.exec('COMMIT');
					} catch (error) {
						db.exec('ROLLBACK');
						throw error;
					}
					for (const connection of server.hocuspocus.documents.get(id)?.getConnections() ?? []) {
						connection.sendStateless('access-ended');
					}
					server.hocuspocus.closeConnections(id);
					send(200);
				}
			} else if (id) {
				const draft = byId.get(id);
				if (!draft) send(404);
				else if (method === 'GET' && action === 'access') {
					if (!version(id, sub, email)) send(403);
					else
						send(200, [
							{ email: draft.ownerEmail, role: 'owner' },
							...grants.all(id).map(({ email }) => ({ email, role: 'editor' }))
						]);
				} else if (draft.owner !== sub) send(403);
				else if (action === 'access' && (method === 'PUT' || method === 'DELETE')) {
					const recipient = emailSchema.parse((await readJson(request))?.email);
					if (!byId.get(id)) send(404);
					else if (recipient === email || recipient === draft.ownerEmail)
						send(400, { message: 'The owner always has access.' });
					else {
						if (method === 'PUT') addGrant.run(id, recipient, randomUUID());
						else {
							removeGrant.run(id, recipient);
							for (const connection of server.hocuspocus.documents.get(id)?.getConnections() ??
								[]) {
								if (connection.context.email === recipient && connection.context.sub !== sub) {
									connection.sendStateless('access-ended');
									connection.close();
								}
							}
						}
						send(
							200,
							grants.all(id).map(({ email }) => ({ email, role: 'editor' }))
						);
					}
				} else send(405);
			} else send(405);
		} catch (error) {
			if (error === null) throw null;
			if (error instanceof z.ZodError || error instanceof SyntaxError)
				send(400, { message: 'Check the details and try again.' });
			else send(500, { message: 'Could not update the shared draft.' });
		}
		throw null;
	}
});

async function readJson(request: AsyncIterable<Buffer>, limit = 128 * 1024) {
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of request) {
		size += chunk.length;
		if (size > limit) throw new SyntaxError('Request is too large.');
		chunks.push(chunk);
	}
	return JSON.parse(Buffer.concat(chunks).toString());
}

await server.listen();
