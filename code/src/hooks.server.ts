import { saveTokens } from '$lib/utils';
import { refreshTokens } from '$lib/actions/aws';
import { errorDetails, logEvent, observe, requestContext } from '$lib/server/observability';
import { randomUUID } from 'node:crypto';
import type { Cookies, Handle, HandleFetch, HandleServerError } from '@sveltejs/kit';

export const handle: Handle = async ({ event, resolve }) => {
	const requestId = requestContext.getStore()?.requestId ?? randomUUID();
	return requestContext.run({ requestId }, async () => {
		const start = performance.now();
		const response = await resolveRequest(event, () => resolve(event));
		const status = response.status;
		logEvent(status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info', 'request.complete', {
			method: event.request.method,
			route: event.route.id,
			status,
			durationMs: Math.round(performance.now() - start)
		});
		const headers = new Headers(response.headers);
		headers.set('X-Request-ID', requestId);
		return new Response(response.body, { status, statusText: response.statusText, headers });
	});
};

export const handleError: HandleServerError = ({ error, event, status, message }) => {
	logEvent('error', 'request.error', {
		method: event.request.method,
		route: event.route.id,
		status,
		...errorDetails(error)
	});
	return { message };
};

async function resolveRequest(
	event: Parameters<Handle>[0]['event'],
	resolve: () => Response | Promise<Response>
) {
	const authenticated = event.cookies.get('refreshToken') && event.cookies.get('idToken');
	const privateRoutes = ['/verse-sets']; // can be expanded later to include other routes

	// navigation to the private routes is prohibited if the user is not authenticated
	if (!authenticated && privateRoutes.includes(event.url.pathname)) {
		return new Response(null, {
			status: 302,
			headers: { location: '/login' }
		});
	}

	return resolve();
}

export const handleFetch: HandleFetch = (input) => {
	const { event, request } = input;
	const url = new URL(request.url);
	const target = url.origin === event.url.origin ? 'same-origin' : url.hostname;
	return observe(`${request.method} ${target}`, () => fetchWithSession(input));
};

async function fetchWithSession({ event, request, fetch }: Parameters<HandleFetch>[0]) {
	// when the token expires, it will automatically be removed from the cookies
	// object because of the configuration used when it was first saved. thus, if we want
	// to check for expiration, it suffices to verify the existence of the token
	if (
		(!event.cookies.get('accessToken') || !event.cookies.get('idToken')) &&
		event.cookies.get('refreshToken')
	) {
		const session = await refreshTokens(event.cookies.get('refreshToken')!);
		if (session) saveTokens({ cookieObj: event.cookies, session });
		else logEvent('warn', 'auth.refresh.unavailable', { route: event.route.id });
	}

	const defaultHeaders = {
		...Object.fromEntries(request.headers),
		Authorization: event.cookies.get('idToken')!,
		'Content-Type': 'application/json'
	};

	// the user id is attached to the request for set updates/creation
	// because we need to track who owns a set.
	// NOTE: this condition could be extended to include other routes
	if (request.method === 'POST' && request.url.endsWith('/sets')) {
		if (!event.cookies.get('idToken')) return new Response(null, { status: 401 });
		request = await addUserIdToRequest(event.cookies, request, defaultHeaders);
	} else {
		request = new Request(request, {
			headers: { ...defaultHeaders }
		});
	}

	return fetch(request);
}

/**
 * Injects the authenticated user's ID into the request body before it is sent.
 *
 * Extracts the user's `sub` claim from the Cognito ID token stored in cookies,
 * and assigns it to `payload.item.userId`. This ensures the user ID is derived
 * from a verified server-side token rather than being supplied by the client,
 * preventing users from spoofing another user's identity.
 *
 * @param cookies - The SvelteKit cookies object.
 * @param request - The outgoing request whose JSON body will be augmented.
 * @param defaultHeaders - Headers to apply to the reconstructed request.
 * @returns A new {@link Request} with the same URL and method as the original,
 * but with `payload.item.userId` set to the authenticated user's ID.
 */
async function addUserIdToRequest(cookies: Cookies, request: Request, defaultHeaders: object) {
	const payload = await request.json();

	const claims = JSON.parse(atob(cookies.get('idToken')!.split('.')[1]));
	payload.item.userId = claims.sub;

	request = new Request(request, {
		headers: { ...defaultHeaders },
		body: JSON.stringify(payload)
	});

	return request;
}
