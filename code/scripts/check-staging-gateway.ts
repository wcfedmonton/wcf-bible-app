import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { decomposeUnverifiedJwt } from 'aws-jwt-verify/jwt';
import { tlsEndpoint } from '../src/lib/collaboration/transportConfig';
import { atomicSetGateway } from '../src/lib/server/atomicSetGateway';
import type { VerseSet } from '../src/lib/utils';

class RehearsalError extends Error {}

const endpoint = tlsEndpoint(process.env.STAGING_GATEWAY_ENDPOINT, 'https:');
const token = process.env.STAGING_GATEWAY_ID_TOKEN;
const gateway = endpoint && token ? atomicSetGateway(endpoint.href, token) : undefined;
const mode = process.argv[2];

if (process.argv.length > 3 || (mode !== undefined && mode !== '--exercise')) {
	console.error('Usage: node --import tsx scripts/check-staging-gateway.ts [--exercise]');
	process.exitCode = 2;
} else if (!endpoint || !token || !gateway) {
	console.error(
		'Set STAGING_GATEWAY_ENDPOINT to the staging HTTPS gateway and STAGING_GATEWAY_ID_TOKEN to a staging Cognito ID token.'
	);
	process.exitCode = 2;
} else if (!(await gateway.available())) {
	console.error(
		'The staging gateway did not confirm the v1 atomic publishing and owner-only deletion contract.'
	);
	process.exitCode = 1;
} else if (mode === '--exercise') {
	try {
		await rehearse(endpoint, token, process.env.STAGING_GATEWAY_OTHER_ID_TOKEN);
	} catch (cause) {
		// Avoid printing credentials or gateway response bodies on failure.
		console.error(cause instanceof RehearsalError ? cause.message : 'Gateway rehearsal failed.');
		process.exitCode = 1;
	}
} else {
	console.log(
		'The staging gateway advertises the v1 contract. Atomicity, retry behavior, and authorization still require the staging write rehearsal.'
	);
}

function requireStep(condition: unknown, message: string): asserts condition {
	if (!condition) throw new RehearsalError(message);
}

function subject(token: string) {
	try {
		// This selects the listing URL. The gateway verifies the token and authorizes requests.
		const { payload } = decomposeUnverifiedJwt(token);
		if (payload.token_use === 'id') return payload.sub;
	} catch {
		return;
	}
}

async function rehearse(endpoint: URL, token: string, otherToken: string | undefined) {
	const owner = subject(token);
	const other = otherToken && subject(otherToken);
	requireStep(
		owner && other && otherToken && owner !== other,
		'Supply ID tokens from two distinct staging accounts using STAGING_GATEWAY_ID_TOKEN and STAGING_GATEWAY_OTHER_ID_TOKEN.'
	);
	const base = endpoint.href.replace(/\/$/, '');
	const id = randomUUID();
	const snapshot: VerseSet = {
		id: `published-${id}`,
		name: `Staging collaboration rehearsal ${id}`,
		lastEdited: new Date().toISOString(),
		verses: [
			{ verseReference: 'John 11:35', translation: 'ASV', text: 'Jesus wept.' },
			{
				verseReference: 'Genesis 1:1',
				translation: 'ASV',
				text: 'In the beginning God created the heavens and the earth.'
			}
		].map((verse, index) => ({ ...verse, verseSetId: `published-${id}`, orderId: index + 1 }))
	};
	const regularSet = {
		...snapshot,
		id,
		verses: snapshot.verses.map((verse) => ({ ...verse, verseSetId: id }))
	};
	const ownerGateway = atomicSetGateway(base, token)!;
	const otherGateway = atomicSetGateway(base, otherToken)!;
	const ownerListing = () => listing(owner, token);

	async function listing(account: string, credential: string): Promise<VerseSet[]> {
		const response = await fetch(`${base}/users/${encodeURIComponent(account)}/sets`, {
			headers: { Authorization: credential, 'Cache-Control': 'no-cache' },
			redirect: 'error',
			signal: AbortSignal.timeout(5000)
		});
		requireStep(response.ok, `Regular set listing failed (HTTP ${response.status}).`);
		const sets = await response.json();
		requireStep(Array.isArray(sets), 'Regular set listing did not return an array.');
		return sets.filter((set) => set?.id === id || set?.name === snapshot.name);
	}

	async function checkPublishedSet(waitForIndex = false) {
		let sets = await ownerListing();
		for (let attempt = 0; waitForIndex && !sets.length && attempt < 10; attempt++) {
			await setTimeout(500);
			sets = await ownerListing();
		}
		requireStep(sets.length === 1, 'Expected exactly one published set in the owner listing.');
		const [set] = sets;
		requireStep(
			set.id === id && set.name === regularSet.name && Array.isArray(set.verses),
			'Published set identity or verse list differs from the snapshot.'
		);
		try {
			assert.deepStrictEqual(
				set.verses
					.map(({ verseSetId, orderId, verseReference, translation, text }) => ({
						verseSetId,
						orderId,
						verseReference,
						translation,
						text
					}))
					.sort((a, b) => a.orderId - b.orderId),
				regularSet.verses
			);
		} catch {
			throw new RehearsalError('Published verses differ from the ordered snapshot.');
		}
		requireStep(
			(await listing(other, otherToken!)).length === 0,
			'The published set appears in the other account’s regular set listing.'
		);
	}

	await listing(other, otherToken);
	requireStep((await ownerListing()).length === 0, 'The rehearsal set already exists.');
	console.log(`Rehearsal set ID: ${id}`);
	let removed = false;
	try {
		let committed = false;
		const lostResponseGateway = atomicSetGateway(base, token, async (url, init) => {
			const response = await fetch(url, init);
			committed = response.ok;
			if (!committed) return response;
			await response.body?.cancel();
			throw new Error('Simulated dropped response');
		})!;
		const first = await lostResponseGateway.publish(snapshot);
		requireStep(
			committed && first.status === 502,
			'Could not simulate response loss after the gateway confirmed publication.'
		);
		await checkPublishedSet(true);
		requireStep((await ownerGateway.publish(snapshot)).ok, 'Publication retry failed.');
		await checkPublishedSet();

		const denied = await otherGateway.deleteWholeSet(id);
		requireStep(
			[403, 404].includes(denied.status),
			`Expected non-owner deletion denial, received HTTP ${denied.status}.`
		);
		await checkPublishedSet();
		requireStep((await ownerGateway.deleteWholeSet(id)).ok, 'Owner deletion failed.');
		const retry = await ownerGateway.deleteWholeSet(id);
		requireStep(retry.ok || retry.status === 404, 'Owner deletion retry failed.');
		requireStep((await ownerListing()).length === 0, 'The deleted set is still visible.');
		requireStep(
			(await ownerGateway.publish(snapshot)).status === 410,
			'Expected HTTP 410 when the original publication is retried after deletion.'
		);
		requireStep(
			(await ownerListing()).length === 0,
			'Publication retry resurrected the deleted set.'
		);
		removed = true;
	} finally {
		if (!removed) {
			await ownerGateway.deleteWholeSet(id);
			const gone = await ownerListing().then(
				(sets) => sets.length === 0,
				() => false
			);
			if (!gone) console.error(`Could not confirm cleanup of rehearsal set ${id}.`);
		}
	}
	console.log(
		'Staging verified one complete owner snapshot, non-owner denial, safe deletion retry, and no resurrection.'
	);
}
