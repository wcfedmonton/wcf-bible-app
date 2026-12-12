import type { SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { validHostedSecret } from '../collaboration/transportConfig';

let client: SecretsManagerClient | undefined;
let cache: { id: string; expires: number; secret: Promise<string | undefined> } | undefined;

export async function hostedControlSecret(secret: string | undefined, secretId?: string) {
	if (!secretId) return validHostedSecret(secret) ? secret : undefined;
	if (cache?.id === secretId && cache.expires > Date.now()) return cache.secret;

	const pending = import('@aws-sdk/client-secrets-manager')
		.then(({ GetSecretValueCommand, SecretsManagerClient }) => {
			client ??= new SecretsManagerClient({});
			return client.send(new GetSecretValueCommand({ SecretId: secretId }), {
				abortSignal: AbortSignal.timeout(2500)
			});
		})
		.then(({ SecretString }) => (validHostedSecret(SecretString) ? SecretString : undefined))
		.catch(() => undefined);
	cache = { id: secretId, expires: Date.now() + 60_000, secret: pending };
	const resolved = await pending;
	if (!resolved && cache?.secret === pending) cache = undefined;
	return resolved;
}
