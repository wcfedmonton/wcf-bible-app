import { dev } from '$app/environment';
import { env } from '$env/dynamic/private';
import type { RequestEvent } from '@sveltejs/kit';
import type { LocalDraft } from '$lib/collaboration/localDraft';
import type { VerseSet } from '$lib/utils';

export function localCollaboration(event: Pick<RequestEvent, 'url' | 'cookies'>) {
	const secret = env.COLLABORATION_LOCAL_SECRET;
	const port = Number(env.COLLABORATION_LOCAL_PORT ?? 4176);
	if (!dev || !secret || !['localhost', '127.0.0.1'].includes(event.url.hostname)) return;

	// Stage 2 uses the existing local app session. Production requires verified Cognito identity.
	const token = event.cookies.get('idToken');
	if (!token || !event.cookies.get('refreshToken')) return;
	let owner: unknown;
	try {
		owner = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub;
	} catch {
		return;
	}
	if (typeof owner !== 'string' || !owner) return;
	const host = `127.0.0.1:${port}`;
	const request = (method: string, body?: string) =>
		fetch(`http://${host}/drafts`, {
			method,
			body,
			headers: { Authorization: `Bearer ${secret}`, 'X-Local-Draft-Owner': owner },
			signal: AbortSignal.timeout(2500)
		});
	return {
		owner,
		url: `ws://${host}`,
		async list(): Promise<LocalDraft[]> {
			const response = await request('GET');
			if (!response.ok) throw new Error('Draft listing failed.');
			return response.json();
		},
		async create(set: VerseSet): Promise<LocalDraft> {
			const response = await request(
				'POST',
				JSON.stringify({
					source: set.id,
					name: set.name,
					verses: [...set.verses]
						.sort((a, b) => a.orderId - b.orderId)
						.map((verse) => ({
							reference: verse.verseReference,
							translation: verse.translation
						}))
				})
			);
			if (!response.ok) throw new Error('Draft creation failed.');
			return response.json();
		}
	};
}
