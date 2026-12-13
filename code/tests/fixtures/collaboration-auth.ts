// Only the collaboration Playwright fixture replaces Cognito with local fixture accounts.
export const CognitoJwtVerifier = {
	create: () => ({
		async verify(token: string) {
			const [header, payload, signature] = token.split('.');
			if (header !== 'fixture' || signature !== 'fixture')
				throw new Error('Unknown fixture token.');
			const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
			if (typeof claims.sub !== 'string' || !claims.sub)
				throw new Error('Missing fixture subject.');
			return claims;
		}
	})
};
