import { AsyncLocalStorage } from 'node:async_hooks';

export const requestContext = new AsyncLocalStorage<{ requestId: string }>();

export function logEvent(
	level: 'info' | 'warn' | 'error',
	event: string,
	fields: Record<string, unknown>
) {
	console[level](JSON.stringify({ level, event, ...requestContext.getStore(), ...fields }));
}

export function errorDetails(error: unknown) {
	if (!(error instanceof Error)) return { errorType: typeof error };
	// Error messages from SDKs and parsers can contain credentials or raw input.
	return {
		errorType: /^[A-Za-z0-9_]+$/.test(error.name) ? error.name : 'Error',
		frames: error.stack
			?.split('\n')
			.slice(1)
			.map((line) =>
				line
					.match(/(?:[/\\]([^/\\\s():]+\.[cm]?[jt]sx?|[^/\\\s():]+\.svelte)):(\d+):(\d+)\)?$/)
					?.slice(1)
					.join(':')
			)
			.filter(Boolean)
			.slice(0, 8)
	};
}

export async function observe<T>(operation: string, run: () => Promise<T>): Promise<T> {
	const start = performance.now();
	try {
		const result = await run();
		const status = result instanceof Response ? result.status : undefined;
		logEvent(
			status && status >= 500 ? 'error' : status && status >= 400 ? 'warn' : 'info',
			'operation.complete',
			{
				operation,
				status,
				durationMs: Math.round(performance.now() - start)
			}
		);
		return result;
	} catch (error) {
		logEvent('error', 'operation.failed', {
			operation,
			durationMs: Math.round(performance.now() - start),
			...errorDetails(error)
		});
		throw error;
	}
}
