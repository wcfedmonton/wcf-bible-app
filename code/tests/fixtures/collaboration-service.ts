import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, type APIRequestContext } from '@playwright/test';
import { backupCollaboration } from '../../scripts/backup-collaboration';

export async function collaborationService(origin: string, request: APIRequestContext) {
	const directory = await mkdtemp(join(await realpath(tmpdir()), 'wcf-sync-'));
	const port = Number(new URL(origin).port) + 1;
	const url = `http://127.0.0.1:${port}`;
	const secret = 'local-browser-fixture';
	let database = join(directory, 'drafts.sqlite');
	let child: ChildProcess | undefined;

	async function stop() {
		if (!child || child.exitCode !== null || child.signalCode !== null) return;
		const exited = once(child, 'exit');
		child.kill();
		await exited;
	}

	return {
		url,
		secret,
		stop,
		failDraftSaves(fail: boolean) {
			const db = new DatabaseSync(database);
			try {
				db.exec(
					fail
						? `CREATE TRIGGER reject_draft_save BEFORE UPDATE OF state ON drafts
							WHEN NEW.deleted = 0 BEGIN SELECT RAISE(ABORT, 'Simulated storage failure'); END`
						: 'DROP TRIGGER IF EXISTS reject_draft_save'
				);
			} finally {
				db.close();
			}
		},
		async start(enabled = true) {
			child = spawn(process.execPath, ['--import', 'tsx', 'scripts/local-collaboration.ts'], {
				env: {
					...process.env,
					COLLABORATION_LOCAL_PORT: String(port),
					COLLABORATION_LOCAL_DB: database,
					COLLABORATION_LOCAL_ORIGIN: origin,
					COLLABORATION_LOCAL_SECRET: secret,
					COLLABORATION_LOCAL_ENABLED: enabled ? '1' : '0'
				},
				stdio: ['ignore', 'ignore', 'inherit']
			});
			await expect
				.poll(
					async () => {
						const response = await request
							.get(`${url}/healthz`, { timeout: 1000 })
							.catch(() => undefined);
						return response?.ok() ? response.json() : null;
					},
					{ timeout: 20_000 }
				)
				.toMatchObject({ status: 'ready', collaborationEnabled: enabled });
		},
		async stageRestore() {
			const snapshot = join(directory, 'backup.sqlite');
			const restored = join(directory, 'restored.sqlite');
			await backupCollaboration(database, snapshot);
			await backupCollaboration(snapshot, restored);
			await stop();
			database = restored;
		},
		async dispose() {
			await stop();
			await rm(directory, { recursive: true, force: true });
		}
	};
}
