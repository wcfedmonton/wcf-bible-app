type Environment = Record<string, string | undefined>;

export function tlsEndpoint(value: string | undefined, protocol: 'https:' | 'wss:') {
	if (!value) return;
	try {
		const url = new URL(value);
		if (
			url.protocol === protocol &&
			url.hostname &&
			!url.username &&
			!url.password &&
			!url.search &&
			!url.hash &&
			!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
		) {
			return url;
		}
	} catch {
		return;
	}
}

export function hostedAppOrigin(value: string | undefined) {
	const url = tlsEndpoint(value, 'https:');
	if (url?.pathname === '/') return url.origin;
}

export function validHostedSecret(value: string | undefined): value is string {
	return typeof value === 'string' && /^[A-Za-z0-9_-]{43,128}$/.test(value);
}

export function collaborationTransport(
	requestUrl: URL,
	environment: Environment,
	development: boolean
) {
	if (environment.COLLABORATION_HOSTED_ENABLED === '1') {
		const origin = hostedAppOrigin(environment.COLLABORATION_APP_ORIGIN);
		const control = tlsEndpoint(environment.COLLABORATION_CONTROL_URL, 'https:');
		const websocket = tlsEndpoint(environment.COLLABORATION_WEBSOCKET_URL, 'wss:');
		const secret = environment.COLLABORATION_HOSTED_SECRET;
		const secretId = environment.COLLABORATION_HOSTED_SECRET_ID?.trim();
		if (
			origin === requestUrl.origin &&
			control &&
			websocket &&
			(secretId || validHostedSecret(secret))
		) {
			return {
				mode: 'hosted' as const,
				control: control.href.replace(/\/$/, ''),
				websocket: websocket.href,
				secret,
				...(secretId ? { secretId } : {})
			};
		}
		return;
	}
	const secret = environment.COLLABORATION_LOCAL_SECRET;
	const port = Number(environment.COLLABORATION_LOCAL_PORT ?? 4176);
	if (
		development &&
		secret &&
		['localhost', '127.0.0.1'].includes(requestUrl.hostname) &&
		Number.isInteger(port) &&
		port > 0 &&
		port < 65536
	) {
		return {
			mode: 'local' as const,
			control: `http://127.0.0.1:${port}`,
			websocket: `ws://127.0.0.1:${port}`,
			secret
		};
	}
}
