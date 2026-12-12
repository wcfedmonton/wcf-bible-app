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

## Hosted rollout

The hosted path is off unless the app opts in and its gateway advertises both atomic operations below. Use a separate staging origin and test data for the first rehearsal.

1. Set a DNS name for the sync proxy and deploy [the Compose configuration](code/deploy/collaboration/compose.yml) on one host with a durable volume. Set `COLLABORATION_SYNC_HOST`, `COLLABORATION_APP_ORIGIN`, and inject a random base64url `COLLABORATION_HOSTED_SECRET` of at least 43 characters. Publish the proxy ports only. The proxy terminates HTTPS/WSS, sends `/sync` upgrades to the private sync service, and strips `/control` from control paths. The service checks the exact browser origin at upgrade and requires the control secret for draft requests. [Caddy reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) · [Caddy path routing](https://caddyserver.com/docs/caddyfile/directives/handle_path)
2. Give the app's SSR role permission to read only the designated Secrets Manager secret. Store the same control secret as its plain string value. Supply the values below as the app's staging build settings. The build allowlists these settings and leaves the secret value out of deployment artifacts. A self-hosted SSR runtime may inject `COLLABORATION_HOSTED_SECRET` at runtime instead of using `COLLABORATION_HOSTED_SECRET_ID`. [Amplify SSR environments](https://docs.aws.amazon.com/amplify/latest/userguide/ssr-environment-variables.html) · [Amplify IAM roles](https://docs.aws.amazon.com/amplify/latest/userguide/add-IAM-roles.html)

   | Setting | Example |
   | --- | --- |
   | `COLLABORATION_APP_ORIGIN` | `https://staging.example.org` |
   | `COLLABORATION_CONTROL_URL` | `https://sync.example.org/control` |
   | `COLLABORATION_WEBSOCKET_URL` | `wss://sync.example.org/sync` |
   | `COLLABORATION_HOSTED_SECRET_ID` | `staging/collaboration/control` |
   | `COLLABORATION_HOSTED_ENABLED` | `1` after confirming the gateway contract |

3. Confirm the staging gateway endpoints below against its real storage. Rehearse with two separate verified Cognito accounts. Verify grant and revocation, offline recovery, one published set after a dropped response, owner-only deletion, and presentation from a fresh browser.
4. Record rehearsal network and device details and measure there. For rollback, set `COLLABORATION_SERVICE_ENABLED=0` in the sync service and restart it with the same database. Refresh the app. The app also honors `COLLABORATION_HOSTED_ENABLED=0` in its runtime environment. Existing gateway-backed sets remain readable when either switch is off.

### Gateway contract

Run the read-only capability check from `code/` with `STAGING_GATEWAY_ENDPOINT`
and `STAGING_GATEWAY_ID_TOKEN` supplied to the process.

```sh
node --import tsx scripts/check-staging-gateway.ts
```

A passing capability check is the prerequisite for the write rehearsal. Use a disposable staging draft and two staging accounts. Interrupt the publication response after the gateway commits, retry with the same request key, and verify through the normal set listing and presenter that exactly one complete set exists. Attempt whole-set deletion as the second account and verify the snapshot and all verses still exist, then delete as the owner and verify a retry leaves the set gone.

Paths below are relative to `GATEWAY_ENDPOINT`, which must use HTTPS in hosted mode. Every request carries the caller's Cognito ID token in the same Authorization header format as the existing gateway. The gateway must verify the token and authorize the resource against the stored owner.

| Operation | Required behavior |
| --- | --- |
| `GET /collaboration/capabilities` | Return `{ "version": 1, "atomicPublication": true, "ownerConditionalDeletion": true }` only when both operations are implemented. The app leaves hosted collaboration off if this check fails. |
| `PUT /collaboration/publications/{setId}` | Accept `{ set }` with a stable UUID and ordered verse rows. Derive the owner from the verified subject. Persist the set and its verses all at once or use a visibility marker that keeps the set hidden until complete. Return `{ set }` only after commit. An identical retry must return the same regular set and must respect any later deletion. The regular set listing used by the presenter must return the committed set. |
| `DELETE /collaboration/sets/{setId}` | Authorize the owner before any write. Delete the set and verses atomically or durably hide the set before retryable cleanup. Deny a non-owner without changing any data. An owner retry after an ambiguous response must be safe. |

The sync service saves the immutable snapshot and retry ID before the app hands the copy off to the hosted gateway. A failed handoff remains retryable with the same ID and payload. Hosted presentation reads the regular set from the gateway after confirmation. The current checkout contains the client contract and local verification. A deployed gateway and real two-account rehearsal are external checks.

### Hosted backup and restore drill

Run these commands from `code/deploy/collaboration/` on the staging host with the same Compose configuration. Choose unused backup and restore paths.

```sh
docker compose exec collaboration node backup.mjs /data/collaboration.sqlite /data/pilot-backup.sqlite
docker compose cp collaboration:/data/pilot-backup.sqlite ./pilot-backup.sqlite
docker compose exec collaboration node backup.mjs /data/pilot-backup.sqlite /data/pilot-restored.sqlite
docker compose stop collaboration
COLLABORATION_SERVICE_DB=/data/pilot-restored.sqlite docker compose up -d --no-deps collaboration
```

The backup command validates the SQLite copy and refuses to replace any existing destination. Keep the exported backup in private storage separate from the live volume. Keep the selected database path in the staging environment for later restarts. Verify editor access and the recovered draft order before retiring the prior database. Gateway-backed publication snapshots stay under the gateway's own backup and restore procedures.
