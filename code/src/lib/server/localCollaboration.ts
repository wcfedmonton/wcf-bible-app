import { dev } from '$app/environment';
import { env } from '$env/dynamic/private';
import { GATEWAY_ENDPOINT, USER_POOL_ID, USER_POOL_CLIENT_ID } from '$env/static/private';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import type { RequestEvent } from '@sveltejs/kit';
import { normalizeDraftEmail, type LocalDraft } from '$lib/collaboration/localDraft';
import type { VerseSet } from '$lib/utils';
import { collaborationTransport } from '$lib/collaboration/transportConfig';
import { atomicSetGateway } from '$lib/server/atomicSetGateway';
import { hostedControlSecret } from '$lib/server/hostedControlSecret';

let verifier: ReturnType<typeof CognitoJwtVerifier.create> | undefined;
declare const __WCF_COLLABORATION_BOOTSTRAP__: Record<string, string | undefined>;

function transportFor(url: URL) {
	return collaborationTransport(url, { ...__WCF_COLLABORATION_BOOTSTRAP__, ...env }, dev);
}

export function localCollaborationUrl(url: URL) {
	return transportFor(url)?.websocket;
}

export function collaborationMode(url: URL) {
	return transportFor(url)?.mode;
}

export async function localCollaboration(event: Pick<RequestEvent, 'url' | 'cookies'>) {
	const transport = transportFor(event.url);
	const token = event.cookies.get('idToken');
	if (!transport || !token || !event.cookies.get('refreshToken')) return;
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
	const gateway =
		transport.mode === 'hosted' ? atomicSetGateway(GATEWAY_ENDPOINT, token) : undefined;
	if (transport.mode === 'hosted' && !(await gateway?.available())) return;
	const secret =
		transport.mode === 'hosted'
			? await hostedControlSecret(transport.secret, transport.secretId)
			: transport.secret;
	if (!secret) return;
	const send = (path: string, method = 'GET', body?: string) =>
		fetch(`${transport.control}${path}`, {
			method,
			body,
			headers: {
				Authorization: `Bearer ${secret}`,
				'X-Local-Draft-Owner': owner,
				'X-Local-Draft-Account-Email': Buffer.from(accountEmail).toString('base64url'),
				'X-Local-Draft-Email': email
			},
			signal: AbortSignal.timeout(2500),
			redirect: 'error'
		});
	const request = (path: string, method?: string, body?: string) =>
		send(`/drafts${path}`, method, body);
	return {
		owner,
		email,
		mode: transport.mode,
		url: transport.websocket,
		gateway,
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
