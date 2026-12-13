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

The latest Windows loopback run used Node 24.13.0 and Chrome 158.0.8127.108 with Playwright trace capture disabled. It measured 60 ms median and 69 ms p95 across 200 remote edits. Ten reconnect trials, each with 20 queued edits, measured 1,407 ms median and 1,428 ms p95. Both browser contexts ran on one device.

## Delivery exit checks

| Phase | Verification |
| --- | --- |
| Merge prototype | 1,000 seeded divergent sequences check convergence, unique entry IDs, independent adds, and delete-versus-move behavior. |
| Editor and sync service | Independent browser contexts check live editing and reopening a draft after process restart. |
| Access and offline | Browser checks cover grants before sign-in, normalized duplicate grants, mismatched and unverified email, revoked and expired tickets, rejected updates, offline reload, failed durable saves, and queued edits after deletion. |
| Publish and integrate | Local checks exercise SQLite failure before preparation and during commit, a lost publish response, a prepared publication racing deletion, and presentation order. Run the gateway exercise against staging to verify deployment-specific authorization and retry. |
| Pilot and benchmark | The loopback drill exercises backup, restore, pause, and resume. Run the hosted restore and rollback drill with two verified accounts, then record the physical devices, network, and timing samples separately. |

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

The AWS staging setup uses [a dedicated EC2 host](code/deploy/collaboration/staging-host.yaml) and [a CloudFront VPC origin](code/deploy/collaboration/staging-edge.yaml). Docker data and SQLite live on a retained encrypted EBS volume mounted at `/srv/logos-sync`. CloudFront provides the browser-facing TLS hostname and forwards to Caddy over the private origin connection. Use the CloudFront distribution domain for both the HTTPS control URL and the WSS URL. Permit TCP port 80 on the host only from the CloudFront-managed VPC origin security group.

On that host, run Docker Compose from `/opt/logos-sync/deploy/collaboration` with `--env-file /etc/logos-sync.env`. The root-owned environment file controls the database path and the pause switch. The Amplify staging branch reads the sync control credential from Secrets Manager using its branch-scoped compute role.

The deployed pilot uses the `staging-collaboration` Amplify branch and the `logos-sync-staging` and `logos-sync-staging-edge` stacks in `ca-central-1`. The browser rehearsal verified a restored SQLite copy from fresh owner and editor sessions, then paused and resumed collaboration. It also created encrypted EBS snapshot `snap-0d9af90f15cb0f6f0`. [Staging app](https://staging-collaboration.df7vrt9cinbsp.amplifyapp.com) · [Sync health](https://d2nhsbakv5m629.cloudfront.net/control/healthz)

1. For a deployment with TLS terminated at Caddy, set a DNS name for the proxy and deploy [the Compose configuration](code/deploy/collaboration/compose.yml) on one host with a durable volume. Set `COLLABORATION_SYNC_HOST`, `COLLABORATION_APP_ORIGIN`, and inject a random base64url `COLLABORATION_HOSTED_SECRET` of at least 43 characters. Publish the proxy ports only. Caddy sends `/sync` upgrades to the private sync service and strips `/control` from control paths. Both deployment modes check the exact browser origin at upgrade and require the control secret for draft requests. [Caddy reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) · [Caddy path routing](https://caddyserver.com/docs/caddyfile/directives/handle_path)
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

The [staging Lambda stack](lambda/collaboration/template.yaml) creates a Cognito-protected REST API and two new DynamoDB tables. By default it creates a dedicated Cognito pool and an admin-only client for the API rehearsal. Set `StagingUserPoolArn` to use an existing staging pool. Keep the entire API on this stack during the pilot, including regular list and mutation routes. They enforce the same ownership and visibility rules as the publication routes. The stack leaves the existing Logos production API and tables untouched.

From `lambda/collaboration/`, validate and deploy into the staging AWS environment with AWS SAM.

```sh
sam validate --lint
sam deploy --guided
```

Use the stack's `GatewayEndpoint` output for both `STAGING_GATEWAY_ENDPOINT` and the staging app's `GATEWAY_ENDPOINT`. The Lambda stages ordered verses in conditional DynamoDB transactions. Its final metadata update adds the publisher to the regular sets index, exposing the snapshot only after the verse writes finish. The listing tolerates stale index rows and reads verses consistently. The rehearsal allows time for a new set to propagate to that index. Owner deletion hides the metadata before cleaning up the verses, and the tombstone makes cleanup retryable and prevents a replay from restoring the set.

Run the handler's storage fault tests locally with `node --test lambda/collaboration/handler.test.mjs` from the repository root.

Run the read-only capability check from `code/` with `STAGING_GATEWAY_ENDPOINT`
and `STAGING_GATEWAY_ID_TOKEN` supplied to the process.

```sh
node --import tsx scripts/check-staging-gateway.ts
```

A passing capability check is the prerequisite for the write rehearsal. Set `STAGING_GATEWAY_OTHER_ID_TOKEN` to a Cognito ID token for a second staging account, then run:

```sh
node --import tsx scripts/check-staging-gateway.ts --exercise
```

The exercise creates a uniquely named two-verse set, discards the first successful publication response, and retries with the same set ID. It checks that only the owner sees one complete snapshot before and after retry, confirms the second account cannot delete it, and checks that owner deletion and retries leave it gone. On failure it attempts cleanup and prints the set ID for follow-up. This exercises retry after commit. Keep the separate two-account browser rehearsal for the app and presenter, and use gateway-side fault injection to verify behavior when storage fails before or during commit.

Paths below are relative to `GATEWAY_ENDPOINT`, which must use HTTPS in hosted mode. Every request carries the caller's Cognito ID token in the same Authorization header format as the existing gateway. The gateway must verify the token and authorize the resource against the stored owner.

| Operation | Required behavior |
| --- | --- |
| `GET /collaboration/capabilities` | Return `{ "version": 1, "atomicPublication": true, "ownerConditionalDeletion": true }` only when both operations are implemented. The app leaves hosted collaboration off if this check fails. |
| `PUT /collaboration/publications/{setId}` | Accept `{ set }` with a stable UUID and ordered verse rows. Derive the owner from the verified subject. Persist the set and its verses all at once or use a visibility marker that keeps the set hidden until complete. Return `{ set }` with the complete snapshot only after commit. An identical retry must return the same regular set. After that set is deleted, return HTTP 410 for the original publication ID. The regular set listing used by the presenter must return the committed set. |
| `DELETE /collaboration/sets/{setId}` | Authorize the owner before any write. Delete the set and verses atomically or durably hide the set before retryable cleanup. Deny a non-owner without changing any data. An owner retry after an ambiguous response must be safe. |

The sync service saves the immutable snapshot and retry ID before the app hands the copy off to the hosted gateway. A failed handoff remains retryable with the same ID and payload. Hosted presentation reads the regular set from the gateway after confirmation. Repeat the live gateway rehearsal before enabling collaboration against a new gateway deployment.

Check `https://<sync-host>/control/healthz` after starting or pausing the sync service. Its response reports database readiness and whether collaboration is enabled. The app SSR log emits `collaboration.publication` with duration, HTTP status, and final outcome. A hosted `committed` event means the gateway confirmed the full snapshot. The sync service logs its own request timings, status codes, and room counts. These events exclude account details, tokens, and verse content.

### Hosted backup and restore drill

Run these commands from `code/deploy/collaboration/` on the staging host with the same Compose configuration. Choose unused backup and restore paths.

```sh
docker compose exec collaboration node backup.mjs /data/collaboration.sqlite /data/pilot-backup.sqlite
docker compose cp collaboration:/data/pilot-backup.sqlite ./pilot-backup.sqlite
docker compose exec collaboration node backup.mjs /data/pilot-backup.sqlite /data/pilot-restored.sqlite
docker compose stop collaboration
COLLABORATION_SERVICE_DB=/data/pilot-restored.sqlite docker compose up -d --no-deps collaboration
```

The backup command validates the SQLite copy and refuses to replace any existing destination. Keep the exported backup in private storage separate from the live volume. Keep the selected database path in the staging environment for later restarts. Verify editor access and the recovered draft order in fresh browser sessions before reconnecting existing clients or retiring the prior database. Existing sessions can replay later edits from their local Yjs stores. Gateway-backed publication snapshots stay under the gateway's own backup and restore procedures.
