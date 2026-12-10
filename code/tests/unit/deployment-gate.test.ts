import assert from 'node:assert/strict';
import { it } from 'node:test';
import { waitForCI } from '../../scripts/wait-for-ci.mjs';

const commit = 'a'.repeat(40);
const sameRun = {
	head_sha: commit,
	head_branch: 'main',
	event: 'push',
	html_url: 'https://example.test/ci'
};
const completed = { ...sameRun, status: 'completed', conclusion: 'success' };

function runGate(responses: Response[]) {
	const requests: URL[] = [];
	const result = waitForCI({
		commit,
		branch: 'main',
		request: async (url: URL) => {
			requests.push(url);
			return responses[requests.length - 1];
		},
		sleep: async () => {},
		attempts: responses.length,
		log: () => {}
	});
	return { result, requests };
}

it('waits for the exact push workflow run to pass', async () => {
	const { result, requests } = runGate([
		Response.json({ workflow_runs: [{ ...completed, head_sha: 'b'.repeat(40) }] }),
		Response.json({ workflow_runs: [{ ...completed, event: 'pull_request' }] }),
		Response.json({ workflow_runs: [{ ...sameRun, status: 'in_progress' }] }),
		Response.json({ workflow_runs: [completed] })
	]);
	await result;
	assert.equal(requests.length, 4);
	assert.equal(requests[0].searchParams.get('head_sha'), commit);
	assert.equal(requests[0].searchParams.get('branch'), 'main');
	assert.equal(requests[0].searchParams.get('event'), 'push');
});

for (const conclusion of ['failure', 'cancelled', 'skipped']) {
	it(`blocks deployment when CI concludes with ${conclusion}`, async () => {
		const { result } = runGate([Response.json({ workflow_runs: [{ ...completed, conclusion }] })]);
		await assert.rejects(result, new RegExp(conclusion));
	});
}

it('does not deploy if CI cannot be verified before the deadline', async () => {
	const { result } = runGate([
		new Response(null, { status: 429 }),
		Response.json({ workflow_runs: [] })
	]);
	await assert.rejects(result, /Timed out waiting/);
});
