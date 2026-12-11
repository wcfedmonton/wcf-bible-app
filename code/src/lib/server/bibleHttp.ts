import { errorDetails, logEvent, observe } from './observability';

export class BibleProviderError extends Error {
	constructor(
		message: string,
		readonly upstreamStatus: number | null = null,
		readonly retryAfter?: number
	) {
		super(message);
	}
}

export class BibleEditionUnavailableError extends BibleProviderError {}

type BibleResponse<T> = { data: T; expiresAt: number };
const requestLimit = 6;
const cacheLimit = 2_000;

function cacheExpiry(headers: Headers, apiBible: boolean) {
	const directives = headers.get('cache-control') ?? '';
	if (
		/(?:^|,)\s*(?:private|no-store|no-cache)\b/i.test(directives) ||
		headers
			.get('vary')
			?.split(',')
			.some((field) => field.trim() === '*')
	)
		return 0;

	const maxAge = /(?:^|,)\s*max-age\s*=\s*"?(\d+)"?/i.exec(directives)?.[1];
	const sharedAge = /(?:^|,)\s*s-maxage\s*=\s*"?(\d+)"?/i.exec(directives)?.[1];
	const defaultAge = apiBible && !directives ? 86_400 : 0;
	const lifetime = Math.min(
		Number(maxAge ?? defaultAge),
		Number(sharedAge ?? Infinity),
		apiBible ? 14 * 86_400 : Infinity
	);
	const age = Number(headers.get('age')) || 0;
	return lifetime > age ? Date.now() + (lifetime - age) * 1_000 : 0;
}

export function createBibleHttpClient<T>(
	decode: (data: unknown, url: string) => T,
	apiBible = false
) {
	const cache = new Map<string, BibleResponse<T>>();
	const pending = new Map<string, Promise<BibleResponse<T>>>();
	const waiting: (() => void)[] = [];
	let active = 0;
	let blockedUntil = 0;

	function checkCooldown() {
		const retryAfter = Math.ceil((blockedUntil - Date.now()) / 1_000);
		if (retryAfter > 0) throw new BibleProviderError('Provider is rate limited', 429, retryAfter);
	}

	async function request(url: string, headers: HeadersInit) {
		checkCooldown();
		if (active >= requestLimit) {
			if (waiting.length >= 48) throw new BibleProviderError('Provider queue is full');
			await new Promise<void>((resolve) => waiting.push(resolve));
		} else {
			active++;
		}

		try {
			checkCooldown();
			let response: Response;
			try {
				response = await observe(`GET ${new URL(url).hostname}`, () =>
					fetch(url, { headers, signal: AbortSignal.timeout(4_000) })
				);
			} catch {
				throw new BibleProviderError('Provider request failed');
			}
			if (response.status === 429) {
				const header = response.headers.get('retry-after');
				const now = Date.now();
				const resumeAt =
					header && /^\d+$/.test(header) ? now + Number(header) * 1_000 : Date.parse(header ?? '');
				blockedUntil = Math.max(blockedUntil, resumeAt > now ? resumeAt : now + 60_000);
				checkCooldown();
			}
			if (!response.ok) throw new BibleProviderError('Provider request failed', response.status);

			try {
				const expiresAt = cacheExpiry(response.headers, apiBible);
				return { data: decode(await response.json(), url), expiresAt };
			} catch (error) {
				if (error instanceof BibleEditionUnavailableError) throw error;
				logEvent('warn', 'bible.response.invalid', {
					provider: new URL(url).hostname,
					status: response.status,
					...errorDetails(error)
				});
				throw new BibleProviderError('Provider returned an invalid response', response.status);
			}
		} finally {
			const next = waiting.shift();
			if (next) next();
			else active--;
		}
	}

	return async function read(url: string, headers: HeadersInit): Promise<BibleResponse<T>> {
		// Provider credentials and request headers are fixed for every lookup on this client.
		const existing = cache.get(url);
		if (existing && existing.expiresAt > Date.now()) return existing;
		cache.delete(url);

		const underway = pending.get(url);
		if (underway) return underway;
		const lookup = request(url, headers);
		pending.set(url, lookup);
		try {
			const result = await lookup;
			if (result.expiresAt > Date.now()) {
				if (cache.size >= cacheLimit) cache.delete(cache.keys().next().value!);
				cache.set(url, result);
			}
			return result;
		} finally {
			pending.delete(url);
		}
	};
}
