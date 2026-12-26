# Testnet operator runbook

BlindSignal runs only on Stellar Testnet. The [manifest](../deployments/testnet.json) is the shared network, asset, verifier and protocol identity. Verify it before any deployment or write. This runbook describes commands present in the repository; it does not authorize a mainnet operation.

`pnpm deploy:testnet` is for a fresh deployment with no `deployments/testnet.json`. It requires `BLINDSIGNAL_DEPLOY_CONFIRM=I_AUTHORIZE_STELLAR_TESTNET_DEPLOYMENT`, checks the live Testnet passphrase and canonical Circle asset, verifies pinned artifacts, builds contracts, then invokes the verifier and protocol deployment scripts in order. The existing manifest makes this command fail closed; use `pnpm verify:deployment` for the live deployment. A Testnet reset needs an operator-reviewed new deployment domain and archived prior evidence before any fresh deployment. The fresh-deployment path has not been rerun against a second live Testnet instance.

## Daily read checks

```sh
pnpm verify:deployment
pnpm testnet:health
```

The first command checks the live RPC network, contract config and official Testnet USDC SAC. The second calls the hosted API's `/readyz`; a healthy response requires the database, deployment, fresh index cursor, no coverage gap and no more than 180 ledgers of lag. `/healthz` only confirms that the API process responds. The provider's heartbeat is a separate availability hint and never proof of settlement. A pending job remains funded until a confirmed settlement or expiry refund.

## Local buyer identity after job #52

The default local `buyer` identity now uses a separate Testnet account from the installed Varial wallet. [Creation, official trustline, funding and isolation evidence](evidence/automation-buyer-isolation-2026-12-20.json) records the public hashes. `pnpm test:automation-buyer-isolation` checks the distinct addresses, official Circle trustline and spendable test USDC without signing. `scripts/fund-rotated-buyer.mjs` saved its signed 5-test-USDC envelope before the one transfer and reconciles the same hash on replay; it must not create a fresh transfer after an ambiguous result.

The earlier encrypted `buyer` file was moved within ignored `private/` to `legacy-buyer.enc.json` because old vaults #2, #3, #4 and #7 still have available test USDC. The normal `identity()` helper refuses to load `legacy-buyer` for signing and rejects any default buyer that matches its public address. Do not run historical money scripts against those old vaults through a local signer. The old key still exists locally, so this change does not identify the signer of job #52 or establish exclusive control of the installed wallet. Installed-wallet financial acceptance remains paused.

## Local public stack

```sh
pnpm install --frozen-lockfile
pnpm bootstrap
export DATABASE_URL='postgres://localhost/blindsignal'
pnpm demo
```

`pnpm demo` migrates and seeds a dedicated local PostgreSQL database, then starts the API, web app and continuous Testnet indexer. Keep a remote production URL out of `DATABASE_URL` unless you intend an operator-reviewed migration. The signing provider is separate and requires its own ignored encrypted snapshot/key material; the public stack cannot settle on behalf of a user. `docker compose up --build -d` is the containerized equivalent for the public stack; `docker compose down` retains the database volume. Do not use `down -v` unless the local demo database is intentionally disposable. See [Compose evidence](evidence/compose-stack-2026-12-16.json).

## Index and database recovery

`pnpm indexer:rebuild` reads current chain objects and drains RPC event pages in bounded batches. A full 100-event page checkpoints at its last event ledger, so `/readyz` remains unready until the final page. The command stops on a retention coverage gap or a batch limit; do not clear that flag without a verified historical source. Existing public events and proof bundles remain in PostgreSQL. [Catch-up](evidence/indexer-catchup-2026-12-16.json) and [replay](evidence/indexer-replay-pagination.json) were tested on disposable databases.

Back up the hosted PostgreSQL read model with the provider's managed backup facility before schema changes. Protect backups because the database includes wallet-session material, even though the chain index is public. Restore to an isolated database, run migrations deliberately, verify `deployment_id`, event/proof counts and `/readyz`, then direct traffic only after comparison. The database is replaceable for money authority but historical events outside RPC retention may not be recoverable from current RPC alone.

## Vercel deployment boundaries

| Target | Command from repository root | Runtime scope |
| --- | --- | --- |
| API | `vercel deploy --prod --yes --project blind-signal-api` | Public API, Postgres URL, auth/index secrets; no provider signing key |
| Frontend | `vercel deploy --prod --yes --project blind-signal --local-config apps/web/vercel.json` | Public Next.js app and API origin; no private snapshot or key |
| Synthetic provider | `bash scripts/deploy-provider.sh` | Separate Vercel Daemon with its own limited Testnet provider secret and synthetic snapshots |

The provider command targets `blind-signal-provider` explicitly, temporarily copies `vercel.provider.json` to the root `vercel.json` and excludes the API entrypoint, then restores both files on exit. The root configuration is required for the Vercel daemon image build; `--local-config` alone produced a READY static deployment with zero daemons. Check `vercel daemons --project blind-signal-provider` for one ready instance and the public provider presence endpoint for a fresh heartbeat before publishing new snapshots. Do not paste secret environment values into commands, Git, browser forms or logs. Confirm each Vercel deployment is READY and the correct alias responds before treating it as live. The frontend alias is [blind-signal.vercel.app](https://blind-signal.vercel.app/); the API alias is [blind-signal-api.vercel.app](https://blind-signal-api.vercel.app/readyz).

Synthetic demo snapshots have a contract maximum age of 86,400 seconds. The hosted daemon refreshes all three seeded services when fewer than six hours remain. It derives a new high-entropy salt from the provider-only base, verifies the current on-chain root, holds a per-service lease, stores the signed publication hash before broadcast, and reconciles that hash before retrying. The shared database stores only public roots and hashes. [The live inventory/revenue v4 rotation](evidence/provider-auto-rotation-2026-12-17.json) settled one fresh proof per template; [the timeout v5 rotation](evidence/timeout-rotation-2026-12-17.json) funded and refunded a fresh job without provider proving. Presence is still a hint, not a settlement guarantee. The timeout service is renewed for quoting but is intentionally excluded from automatic proof settlement.

For local recovery or an operator-directed refresh, first run `pnpm testnet:sync-rotated-snapshots` to reconstruct any missing auto-derived versions into ignored encrypted local backups; it checks each root against Testnet and is safe to rerun. Then run `pnpm testnet:refresh-snapshots --stage-only`, followed by `BLINDSIGNAL_PROVIDER_VERCEL_CWD=/tmp/blindsignal-provider-env pnpm exec tsx scripts/update-provider-snapshots-env.ts` from a locally linked provider project directory, deploy with `bash scripts/deploy-provider.sh`, verify one ready daemon and a fresh heartbeat, and finally run `pnpm testnet:refresh-snapshots --publish-only`. The first phase creates a resumable private plan. The environment updater streams backups directly into the provider project's production environment; it prints only version numbers. The publish phase saves each transaction hash before broadcast and reconciles prior submissions on rerun. Never publish if the provider daemon has not loaded the matching versions; stop or coordinate its automatic refresh before staging a competing version. Repeat a funded settlement and the hosted UI checks after the refresh.

For the privacy sentinel, use the pinned daemon-aware CLI: `npm exec --yes --package=vercel@69.4.0 -- vercel logs runtime --project blind-signal-provider --query 'source:daemon' --since 20m --limit 1000 --json > /tmp/blindsignal-provider-log-audit.jsonl`. The older installed Vercel CLI's `vercel logs` returned zero daemon rows, while 69.4.0 retrieved them. Save raw logs only in that ignored local file, then run `node --env-file=.env.vercel.local scripts/test-privacy-sentinel.mjs`; the script publishes counts and zero-match results, not raw logs or secret sentinels. Capture logs soon after a real settlement. The sentinel marks its result partial unless it observes both proving and settlement stage logs for the newest checked job.

GitHub Actions has not executed a job because GitHub reports an unresolved owner-account billing lock. Reproduce the current checks with `pnpm lint`, `pnpm test`, `pnpm typecheck`, `pnpm web:build`, `WEB_ORIGIN=https://blind-signal.vercel.app pnpm ui:test`, and `TEST_WEB_ORIGIN=https://blind-signal.vercel.app pnpm ui:a11y`. [The December 20 local gate](evidence/release-gate-2026-12-20-ba106e9.json) records outputs for source `ba106e9`; it is not a hosted CI pass or a full rerun of subsequent changes. December 22 provider profile, directory and snapshot-history checks have separate evidence in [EVIDENCE.md](EVIDENCE.md). The [latest billing check](evidence/github-ci-billing-2026-12-22.json) confirms the runner still did not start after public repository access was restored.

## Incidents and reset

- **RPC outage or wrong network:** freeze signing, preserve any signed transaction hash, and check the original hash/state when RPC returns. A `NOT_FOUND` response alone does not authorize a new monetary transaction.
- **Provider down:** check its presence heartbeat and funded-job deadlines. Do not claim off-chain proving progress from a missing telemetry report; let jobs reach the contract's refund path if no proof arrives.
- **Archived storage:** stop the affected write, identify and restore the exact ledger key using supported Stellar tooling, confirm restoration, re-read obligations and re-simulate the original action. The application reports `STORAGE_RESTORE_REQUIRED`; it does not auto-restore.
- **Testnet reset or deployment mismatch:** stop writes and mark old receipts historical. Re-derive/verify the official asset SAC, redeploy verifier/protocol with a new domain and manifest, reseed synthetic commitments, and rebuild a new index namespace. Never reuse old signed intents or silently reinterpret old hashes.
- **Suspected key exposure:** stop the synthetic worker, revoke affected agent vaults when possible, inspect active funded obligations, rotate limited identities where protocol rules allow, and publish an incident note. Existing jobs remain bound to original provider/terms and may require expiry refunds.

See [SECURITY.md](SECURITY.md) for threat boundaries and [ACCEPTANCE.md](ACCEPTANCE.md) for checks that remain open.

A fresh database may start after the deployment ledger has aged out of Stellar RPC. The indexer resumes at the oldest ledger reported by RPC and rebuilds current public objects from contract reads. The catalog can serve data while `/readyz` returns 503 with `coverageGap: true`. Historical events and proof bundles outside retention require a verified archive.
