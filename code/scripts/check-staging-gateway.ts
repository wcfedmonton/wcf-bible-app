import { atomicSetGateway } from '../src/lib/server/atomicSetGateway';

const endpoint = process.env.STAGING_GATEWAY_ENDPOINT;
const token = process.env.STAGING_GATEWAY_ID_TOKEN;
const gateway = endpoint && token ? atomicSetGateway(endpoint, token) : undefined;

if (!gateway) {
	console.error(
		'Set STAGING_GATEWAY_ENDPOINT to the staging HTTPS gateway and STAGING_GATEWAY_ID_TOKEN to a staging Cognito ID token.'
	);
	process.exitCode = 2;
} else if (!(await gateway.available())) {
	console.error(
		'The staging gateway did not confirm the v1 atomic publishing and owner-only deletion contract.'
	);
	process.exitCode = 1;
} else {
	console.log(
		'The staging gateway advertises the v1 contract. Atomicity, retry behavior, and authorization still require the staging write rehearsal.'
	);
}
