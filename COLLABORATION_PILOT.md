# Collaborative Verse Sets pilot

The current pilot runs on loopback. It exercises the same Verse Sets editor, WebSocket service, SQLite snapshots, and presentation view used in local development. Use the app’s existing [local setup](code/README.md) before a manual rehearsal.

## Measure the local pilot

Run from `code/` with Node 24 and a Playwright browser installed.

```powershell
$env:PLAYWRIGHT_COLLABORATION = '1'
npm run test:browser -- tests/browser/collaboration.spec.ts --workers=1
npm run test:unit

$env:PLAYWRIGHT_COLLABORATION_BENCHMARK = '1'
npm run test:browser -- tests/browser/collaboration-benchmark.spec.ts --workers=1 --reporter=list,html
```

The benchmark steps through 200 confirmed remote reorders and 10 reconnect trials. For each reconnect it saves 20 offline edits, reloads offline, and verifies the original order is still visible in the other browser. When the connection comes back, it checks that both browsers show the expected order and the reconnecting editor is back online. The HTML report attaches the raw samples and prints the median and nearest-rank p95. With 10 reconnect trials, p95 is the slowest sample.

The controller uses one monotonic clock from edit dispatch or network enablement to browser confirmation. This includes Playwright dispatch and observation overhead. The two isolated accounts run on one host, so the measurements describe loopback. Record the network, devices, sample counts, and results separately when rehearsing on venue Wi‑Fi.

### Local baseline

One Windows loopback run using Node 24.13.0 and Edge 159.0.4402.55 produced these results.

| Measurement | Samples | Median | p95 |
| --- | --- | --- | --- |
| Edit dispatch to remote render | 200 | 71 ms | 106 ms |
| Network enablement to convergence | 10 | 1,403 ms | 1,430 ms |

The unit suite exercises 1,000 seeded Yjs merge scenarios. The browser check covers direct access grants, offline editing, a dropped publish response and retry, presentation order, restoring a live backup, and switching collaboration off and on. CI runs the functional checks. Run performance measurements separately so runner load does not become a release gate.

## Back up and restore

Run from `code/`. Use the database path configured for the sync service if it differs from the default.

```powershell
node --import tsx scripts/backup-collaboration.ts .collaboration.sqlite .collaboration.sqlite.pilot-backup
node --import tsx scripts/backup-collaboration.ts .collaboration.sqlite.pilot-backup .collaboration.sqlite.pilot-restored
```

The command takes a consistent SQLite copy and runs `quick_check`. Each destination must be new. Keep backup files private since they contain verse sets and membership records.

To exercise recovery, stop the sync service, set `COLLABORATION_LOCAL_DB=.collaboration.sqlite.pilot-restored` in its terminal, and restart it on the same port and with the same origin and secret. Open a known shared draft in both accounts and verify its order and editor access. Open a published set from the presenter and verify its order. Keep the original database until the recovered copy passes those checks.

## Pause and resume

1. Let connected editors finish syncing. Create a backup.
2. Stop the sync service. Set `COLLABORATION_LOCAL_ENABLED=0` in its terminal and restart with `npm run dev:collaboration`. Keep the same database and connection settings.
3. Check `/healthz` on the loopback sync service for `collaborationEnabled: false`. Refresh Verse Sets in each browser. Shared draft actions are paused. The personal set list and published sets remain available to read. A device that is already offline can still have a cached copy until it reconnects.
4. Remove the environment variable or set it to `1`, restart the sync service, and reload Verse Sets. Verify that the same owner and editor can reopen the draft. An online page that sees the pause clears its cached offline page so it cannot reopen that page offline until collaboration is enabled again.

Set `COLLABORATION_LOCAL_LOG=1` in the sync terminal to emit JSON request durations, HTTP outcomes, and active room counts without email addresses, tokens, or verse text. Use those fields alongside browser measurements when comparing runs.

## Hosted rehearsal gate

The current service binds to loopback and the app exposes collaboration only in development. A hosted rehearsal requires a secured WSS deployment with an explicit origin, a durable volume and tested restore, live Cognito verification with two accounts, and confirmation of the deployed gateway contract for publishing and whole-set deletion. Run the same functional rehearsal and record venue Wi‑Fi measurements after those dependencies are verified.
