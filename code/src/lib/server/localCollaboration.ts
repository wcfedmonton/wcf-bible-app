import { dev } from '$app/environment';
import { env } from '$env/dynamic/private';
import { USER_POOL_ID, USER_POOL_CLIENT_ID } from '$env/static/private';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import type { RequestEvent } from '@sveltejs/kit';
import { normalizeDraftEmail, type LocalDraft } from '$lib/collaboration/localDraft';
import type { VerseSet } from '$lib/utils';

let verifier: ReturnType<typeof CognitoJwtVerifier.create> | undefined;

export function localCollaborationUrl(url: URL) {
	if (!dev || !env.COLLABORATION_LOCAL_SECRET || !['localhost', '127.0.0.1'].includes(url.hostname))
		return;
	return `ws://127.0.0.1:${Number(env.COLLABORATION_LOCAL_PORT ?? 4176)}`;
}

export async function localCollaboration(event: Pick<RequestEvent, 'url' | 'cookies'>) {
	const url = localCollaborationUrl(event.url);
	const token = event.cookies.get('idToken');
	if (!url || !token || !event.cookies.get('refreshToken')) return;
	let identity;
	try {
		verifier ??= CognitoJwtVerifier.create({
			userPoolId: USER_POOL_ID,
			clientId: USER_POOL_CLIENT_ID,
			tokenUse: 'id'
		});
		identity = await verifier.verify(token);
	} catch {
		return;
	}
	const owner = identity.sub;
	const accountEmail =
		typeof identity.email === 'string' ? normalizeDraftEmail(identity.email) : '';
	const email = identity.email_verified === true ? accountEmail : '';
	const send = (path: string, method = 'GET', body?: string) =>
		fetch(`${url.replace('ws:', 'http:')}${path}`, {
			method,
			body,
			headers: {
				Authorization: `Bearer ${env.COLLABORATION_LOCAL_SECRET}`,
				'X-Local-Draft-Owner': owner,
				'X-Local-Draft-Account-Email': Buffer.from(accountEmail).toString('base64url'),
				'X-Local-Draft-Email': email
			},
			signal: AbortSignal.timeout(2500)
		});
	const request = (path: string, method?: string, body?: string) =>
		send(`/drafts${path}`, method, body);
	return {
		owner,
		email,
		url,
		request,
		published: (path = '', method?: string, body?: string) =>
			send(`/published${path}`, method, body),
		async list(): Promise<LocalDraft[] | 'paused'> {
			const response = await request('');
			if (response.status === 423) return 'paused';
			if (!response.ok) throw new Error('Draft listing failed.');
			return response.json();
		},
		create(set: VerseSet, email: string) {
			return request(
				'',
				'POST',
				JSON.stringify({
					source: set.id,
					name: set.name,
					email,
					verses: [...set.verses]
						.sort((a, b) => a.orderId - b.orderId)
						.map((verse) => ({
							reference: verse.verseReference,
							translation: verse.translation
						}))
				})
			);
		}
	};
}

export async function collaborationResponse(request: Promise<Response>) {
	const response = await request.catch(() => undefined);
	if (!response)
		return Response.json({ message: 'The collaboration service is unavailable.' }, { status: 502 });
	return new Response(response.body, {
		status: response.status,
		headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
	});
}
