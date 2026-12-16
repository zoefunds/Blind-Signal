# Testnet operator runbook

BlindSignal runs only on Stellar Testnet. The [manifest](../deployments/testnet.json) is the shared network, asset, verifier and protocol identity. Verify it before any deployment or write. This runbook describes commands present in the repository; it does not authorize a mainnet operation.

## Daily read checks

```sh
pnpm verify:deployment
pnpm testnet:health
```

The first command checks the live RPC network, contract config and official Testnet USDC SAC. The second calls the hosted API's `/readyz`; a healthy response requires the database, deployment, fresh index cursor, no coverage gap and no more than 180 ledgers of lag. `/healthz` only confirms that the API process responds. The provider's heartbeat is a separate availability hint and never proof of settlement. A pending job remains funded until a confirmed settlement or expiry refund.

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

The provider command targets `blind-signal-provider` explicitly, uses `vercel.provider.json`, temporarily excludes the API entrypoint, and restores `.vercelignore` on exit. Its target/config behavior was checked with a local CLI stub; [the check](evidence/provider-deploy-guard-2026-12-16.json) did not redeploy the daemon. Do not paste secret environment values into commands, Git, browser forms or logs. Confirm each Vercel deployment is READY and the correct alias responds before treating it as live. The frontend alias is [blind-signal.vercel.app](https://blind-signal.vercel.app/); the API alias is [blind-signal-api.vercel.app](https://blind-signal-api.vercel.app/readyz).

GitHub Actions has not executed a job because GitHub reports an unresolved owner-account billing lock. Reproduce the current checks with `pnpm test`, `pnpm typecheck`, `pnpm web:build`, `WEB_ORIGIN=https://blind-signal.vercel.app pnpm ui:test`, and `TEST_WEB_ORIGIN=https://blind-signal.vercel.app pnpm ui:a11y`. [The dated local gate](evidence/local-gate-2026-12-16.json) records outputs; it is not a hosted CI pass.

## Incidents and reset

- **RPC outage or wrong network:** freeze signing, preserve any signed transaction hash, and check the original hash/state when RPC returns. A `NOT_FOUND` response alone does not authorize a new monetary transaction.
- **Provider down:** check its presence heartbeat and funded-job deadlines. Do not claim off-chain proving progress from a missing telemetry report; let jobs reach the contract's refund path if no proof arrives.
- **Archived storage:** stop the affected write, identify and restore the exact ledger key using supported Stellar tooling, confirm restoration, re-read obligations and re-simulate the original action. The application reports `STORAGE_RESTORE_REQUIRED`; it does not auto-restore.
- **Testnet reset or deployment mismatch:** stop writes and mark old receipts historical. Re-derive/verify the official asset SAC, redeploy verifier/protocol with a new domain and manifest, reseed synthetic commitments, and rebuild a new index namespace. Never reuse old signed intents or silently reinterpret old hashes.
- **Suspected key exposure:** stop the synthetic worker, revoke affected agent vaults when possible, inspect active funded obligations, rotate limited identities where protocol rules allow, and publish an incident note. Existing jobs remain bound to original provider/terms and may require expiry refunds.

See [SECURITY.md](SECURITY.md) for threat boundaries and [ACCEPTANCE.md](ACCEPTANCE.md) for checks that remain open.
