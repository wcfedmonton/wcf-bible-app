import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const githubWorkflow =
	'https://api.github.com/repos/wcfedmonton/wcf-bible-app/actions/workflows/ci.yml/runs';

export async function waitForCI({
	commit,
	branch,
	request = fetch,
	sleep = delay,
	attempts = 40,
	log = console.log
}) {
	if (!/^[a-f0-9]{40}$/.test(commit) || !branch) {
		throw new Error('The checked-out Git commit and Amplify branch are required.');
	}

	const endpoint = new URL(githubWorkflow);
	endpoint.search = new URLSearchParams({
		head_sha: commit,
		branch,
		event: 'push',
		per_page: '10'
	});

	for (let attempt = 0; attempt < attempts; attempt += 1) {
		const response = await request(endpoint, {
			headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
			signal: AbortSignal.timeout(10_000)
		}).catch((error) => {
			log(`GitHub Actions could not be reached: ${error.message}`);
			return null;
		});

		if (response?.ok) {
			const { workflow_runs: runs } = await response.json();
			const run = runs.find(
				(candidate) =>
					candidate.head_sha === commit &&
					candidate.head_branch === branch &&
					candidate.event === 'push'
			);
			if (run?.status === 'completed') {
				if (run.conclusion !== 'success') {
					throw new Error(`CI concluded with "${run.conclusion}" for ${commit}. ${run.html_url}`);
				}

				log(`CI passed for ${commit}. ${run.html_url}`);
				return;
			}
			log(`Waiting for CI for ${commit} on ${branch} (${run?.status ?? 'not started'}).`);
		} else if (response) {
			log(`GitHub Actions returned HTTP ${response.status} while checking ${commit}.`);
			if (response.status !== 403 && response.status !== 429 && response.status < 500) {
				throw new Error(`Cannot verify GitHub Actions for ${commit}: HTTP ${response.status}.`);
			}
		}

		if (attempt < attempts - 1) await sleep(20_000);
	}

	throw new Error(`Timed out waiting for a successful CI run for ${commit} on ${branch}.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	try {
		await waitForCI({ commit: process.argv[2], branch: process.argv[3] });
	} catch (error) {
		console.error(error.message);
		process.exitCode = 1;
	}
}
