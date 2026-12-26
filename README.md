# BlindSignal — Buy answers. Not data.

[Live Stellar Testnet app](https://blind-signal.vercel.app/) · [Public API](https://blind-signal-api.vercel.app/v1/config) · [Source repository](https://github.com/zoefunds/Blind-Signal) · [Progress](PROGRESS.md) · [Acceptance matrix](docs/ACCEPTANCE.md) · [Security model](docs/SECURITY.md)

BlindSignal sells fixed inventory and revenue threshold answers backed by real Groth16 proofs. A provider proves locally against a committed 16-slot snapshot. The Stellar Testnet contract verifies the proof before atomic settlement in official Circle test USDC. Both YES and NO are billable. Unsettled jobs can be fully refunded after expiry. Test assets have no monetary value.

![BlindSignal live Stellar Testnet landing page at desktop width](docs/evidence/ui/judge-home-1440.png)

*Captured from the deployed app on December 18, 2026; the displayed Testnet activity counts change as transactions are indexed. [Mobile capture and verification](docs/evidence/ui/judge-screenshots-2026-12-18.json).*

The deployed contract is `CAOCZNKMR52RFHKBYBH4BYA3LSG7KSFA73UQ5IWY4WZDQ4IU7CBKN5KS`; its immutable verifier is `CBNSMGBNVMLPLQO2Q5BNK6FJHIGD4W27QK7PUAN355MSOOCJ7ZV23NVU`. Always read [the full deployment manifest](deployments/testnet.json) and verify the Testnet passphrase. There is no mainnet configuration.

## Try the live app

1. Open the [guided demo](https://blind-signal.vercel.app/demo). Browse without connecting a wallet.
2. Install [Varial (formerly Freighter)](https://varialwallet.com/), select Stellar Testnet, and [set up XLM and the official USDC trustline](https://blind-signal.vercel.app/onboarding). After the wallet signs the trustline, review its saved hash and click the separate **Submit signed trustline on Testnet** button; signing alone does not cause BlindSignal to post it. Circle's faucet supplies test USDC; Friendbot supplies XLM only. The [installed-wallet acceptance checklist](docs/MANUAL_WALLET_ACCEPTANCE.md) records the remaining live checks.
3. Pick an approved inventory or revenue threshold in the [marketplace](https://blind-signal.vercel.app/marketplace), review the exact quote, sign in Varial, then click the separate **Submit signed transaction on Testnet** button after checking the contract and amount. Track the on-chain job only after confirmation. Installed-wallet transaction tests are paused while the [job #52 prompt discrepancy](docs/evidence/ui/installed-varial-prompt-disappearance-job-52-2026-12-17.json) is investigated; use the public receipt and demo without signing in the meantime.
4. If the provider worker settles, inspect the public receipt and run independent proof verification. If the job expires, request a full refund. The timeout service deliberately demonstrates this branch.
5. Providers can register and publish service metadata and a commitment from a local-only snapshot. Agent owners can create narrow vault policies, deposit, revoke, and withdraw available funds.

A [browser-queued agent run](docs/evidence/agent-browser-funded-ui-2026-12-17.json) on Testnet vault #11 funded job #53 through the dedicated local agent. The provider settled its real proof, and the [independent observer](docs/evidence/agent-browser-funded-2026-12-17.json) verified the public bundle, contract state and official test USDC credits. The owner browser used an isolated valid signed-message bridge for this check; installed Varial transaction testing remains paused as noted above. The vault page now displays the run trace and disables new requests after its lifetime cap is exhausted.

No real funds or personal records belong on this public Testnet. Demo records are synthetic and self-attested. A proof establishes computation against a snapshot, not its truth or completeness. Answers, proof, addresses, timestamps, and payments are public.

## Evidence

- [Feasibility settlement](https://stellar.expert/explorer/testnet/tx/3ebcda0a93386eb978124f84b189c3e03bc11f8a1ca2cf99d1d5a37abadd6cf7): valid proof released official test USDC.
- [Core protocol smoke](docs/evidence/latest-smoke.json): both templates and both answer outcomes, invalid proof/replay rejection simulations, direct and vault refunds, constrained agent purchase, revocation, and owner recovery.
- [Shared SDK funding](https://stellar.expert/explorer/testnet/tx/ec70366afa7e6aa452c075f97bc1638b87f7656d4c0bb1e2151fd9d4105f748a) and [provider-worker settlement](https://stellar.expert/explorer/testnet/tx/c18946f6dcead10c878c0efead50f3afee85ab3e59747c6c1f9fed8bcbf259cf) on refreshed snapshot v2.
- [Unattended hosted provider settlement](docs/evidence/hosted-provider-smoke.json): job #9 funded by the buyer and settled by the Vercel daemon with a real proof and Circle Testnet USDC.
- [Automatic synthetic snapshot rotation](docs/evidence/provider-auto-rotation-2026-12-17.json): the daemon published inventory and revenue v4 before expiry; newly funded jobs #42–43 settled with independently verified public proofs, including one after a daemon restart. The [timeout-only rotation](docs/evidence/timeout-rotation-2026-12-17.json) kept the refund demo fundable without proving or settling its job.
- [Autonomous agent run](docs/evidence/agent-autonomy-smoke.json): owner-funded vault #2, separate agent-signed job #10, verified answer, and monotonic gross allocation. The [run trace](docs/evidence/agent-run-b3975335e78d5b91.json) records each actual decision and transaction.
- [MCP request](docs/evidence/mcp-request-live.json) and [MCP refund](docs/evidence/mcp-refund-live.json): a capped agent-funded query settled after a real proof, and a separate expired job returned 0.50 official Testnet USDC to its original buyer. Both repeated calls reconciled their original hashes.
- [Guarded agent job #60](docs/evidence/constrained-agent-run-2026-12-20.json) and [guarded MCP job #61](docs/evidence/constrained-mcp-run-2026-12-20.json): the delegated signer inspected the transaction before signing; both Testnet jobs settled with real proofs and exact 0.49/0.01 official test USDC payouts. The [pre-sign denial check](docs/evidence/agent-signer-boundary-2026-12-20.json) left job count unchanged, and read-only verification commands are documented below.
- [Typed objective agent job #62](docs/evidence/typed-agent-run-2026-12-20.json): the hosted owner selected scope, threshold 1,000, 0.50 test USDC ceiling, three quote attempts and five-minute local run limit; the guarded agent funded one job, the provider settled a real NO proof, and a read-only observer verified both Testnet hashes and the exact official USDC split. The [mobile completion check](docs/evidence/ui/typed-agent-run-complete-2026-12-20.json) shows the actual run and job link.
- [Deployed frontend buyer flow](docs/evidence/ui/live-wallet-bridge.json): a Node-held test key authenticated and funded job #35 through the live mobile UI; the provider settled a valid NO proof and the public receipt reverified it. The isolated bridge does not replace installed-wallet acceptance.
- [Deployed frontend timeout flow](docs/evidence/ui/live-refund-bridge.json): the same isolated wallet bridge funded job #36, reloaded its funded monitor and refunded full escrow after expiry. The terminal UI and Testnet transactions were verified; installed-wallet reconnect remains open.
- [Installed Varial buyer purchase](docs/evidence/ui/installed-varial-purchase-job-51-2026-12-17.json): the user approved a 0.50 official Testnet USDC job #51 transaction in the wallet; Horizon confirmed the buyer debit, and the hosted provider settled a valid NO proof. The public bundle passed independent SDK and live browser verification. Provider-side installed-wallet approval and wallet negative cases remain open.
- [Wallet prompt discrepancy](docs/evidence/ui/installed-varial-prompt-disappearance-job-52-2026-12-17.json): a second installed Varial prompt disappeared without user approval, yet a 0.50 test USDC job #52 purchase and valid provider settlement confirmed on-chain. The signature mechanism remains unknown. Installed-wallet transaction tests are paused. The deployed frontend now holds returned signatures until a separate site-level Submit click; an [isolated deployed-browser test](docs/evidence/ui/signed-submit-gate-2026-12-17.json) verified sign, reload, discard and explicit submit with RPC broadcast blocked.
- [Public transaction lookup](https://blind-signal.vercel.app/support): paste a 64-character Testnet hash to see RPC status, ledger and Horizon UTC close time. If RPC has lost a historical record, the read-only lookup checks Horizon and labels that source. [Job #52 lookup evidence](docs/evidence/ui/transaction-close-time-2026-12-18.json) confirms `SUCCESS` in ledger 6302182 at 2026-12-17 19:09:24 UTC. This cannot establish whether Varial displayed the transaction or who approved a prompt; the extension has no hash lookup in Activity.
- [Public proof receipt](https://blind-signal.vercel.app/receipts/8), with browser-side digest checking and direct native-verifier simulation.
- [Browser route and viewport checks](docs/evidence/ui/browser-smoke.json) and [interaction checks](docs/evidence/ui/interactions.json). These do not replace a manual Varial signing test.

For the full transaction map and current test limits, see [EVIDENCE.md](docs/EVIDENCE.md) and [LIMITATIONS.md](docs/LIMITATIONS.md). The [protocol](docs/PROTOCOL.md), [cryptography](docs/CRYPTO.md), [system architecture](docs/ARCHITECTURE.md), [API](docs/API.md) with its [OpenAPI specification](docs/openapi.json), [provider](docs/PROVIDER.md) and [agent/MCP](docs/AGENT.md) references document the implemented interfaces and trust boundaries. [Threats](docs/THREAT_MODEL.md) and [market validation status](docs/MARKET_VALIDATION.md) distinguish tested engineering from open security and product evidence. The [new 2:56 live Testnet demo](docs/evidence/media/live-testnet-journey-2026-12-18-c.webm) shows job #57's locally SDK-signed funding and real proof-conditioned settlement; its original continuous capture was uniformly sped up by 1.16×. [Public evidence](docs/evidence/live-testnet-demo-2026-12-18-c.json) distinguishes separate historical refund, agent and negative-simulation scenes. The separate [installed Varial buyer purchase](docs/evidence/ui/installed-varial-purchase-job-51-2026-12-17.json) confirms job #51. A [fresh job #64](docs/evidence/provider-patch-settlement-job-64-2026-12-26.json) independently verifies real proof settlement and the official test USDC payout after the provider dependency update. The [operator runbook](docs/OPERATIONS.md) and [submission handoff](docs/SUBMISSION.md) remain available. DoraHacks submission is not claimed.

The verifier uses a single-operator Testnet-only setup and has not been independently audited. This release is Testnet-only and has no mainnet financial use. See [PROGRESS.md](PROGRESS.md) for current unfinished work and acceptance gates.

## Development

Use Node 24.24.0 (`.nvmrc`), pnpm 9.15.9 and the pinned Rust 1.95.0 toolchain with `wasm32v1-none`. `pnpm contracts:build` installs Stellar CLI 30.0.1 from a checksum-verified official release when absent, then builds the contracts; `pnpm bindings:check` compares the generated client with the exact deployed-WASM hash. The installer supports macOS and Linux on arm64 and x64. Linux needs `libdbus-1-3` and `libudev1`; CI installs both. Windows contract builds are not configured.

For a local stack, create a dedicated PostgreSQL database, export its `DATABASE_URL` (see [`.env.example`](.env.example)), then run `pnpm demo`. That single command migrates the database, imports verified public metadata, builds the frontend, and starts the API, frontend and Testnet indexer. It does not start a provider signer; use the separate encrypted provider setup for that role. On a fresh database, the original deployment ledger can be outside RPC retention. The indexer rebuilds current objects from the earliest available ledger and marks `coverageGap: true`; `/readyz` returns 503 until historical coverage is restored from a verified archive. Use the hosted deployment for historical receipts and proof bundles. `pnpm dev` starts the same stack with Next.js development mode. `API_PORT` and `WEB_PORT` can change the local ports; remote databases require an explicit `BLINDSIGNAL_ALLOW_REMOTE_DB=1` because startup runs migrations.

Docker Compose provides the same public Testnet stack in isolated containers. It starts PostgreSQL, runs migrations and metadata import once, then starts the API, indexer and frontend. The provider image is an optional profile and requires an ignored `.env.provider` containing `BLINDSIGNAL_PROVIDER_SECRET` and `BLINDSIGNAL_PROVIDER_SNAPSHOTS`; no signer is included in an image. The API is internal to the Compose network. Set `WEB_BIND_PORT` to change the host port from 3000.

```sh
docker compose up --build -d
docker compose ps
docker compose down
# Add -v to down only when you intend to delete the local demo database.
```

The [Compose smoke evidence](docs/evidence/compose-stack-2026-12-16.json) covers real indexed Testnet listings and a public proof receipt. The optional provider image built and failed closed without runtime secrets; a Compose provider-signed transaction has not been claimed.

```sh
pnpm install --frozen-lockfile
pnpm bootstrap
export DATABASE_URL='postgres://localhost/blindsignal'
pnpm demo
```

Useful read-only and test commands:

```sh
pnpm verify:deployment
pnpm sdk:receipt-live    # read-only public proof verification against historical Testnet jobs
pnpm sdk:workspace-live  # local workspace package import and unsigned Testnet simulation
pnpm cli help             # read-only commands and local Testnet money workflows
pnpm cli:read-test        # live reads and no-spend CLI guard
pnpm testnet:health
pnpm ui:privacy-egress # hosted browser import/export with an isolated auth fixture; no private key or transaction
pnpm indexer:rebuild
pnpm bindings:check       # after pnpm contracts:build; compares deployed-WASM ABI bindings
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e            # with the local app running
```

Pinned public circuit artifacts are in the [phase 0 release](https://github.com/zoefunds/Blind-Signal/releases/tag/phase0-artifacts-v1). The local provider worker additionally needs the encrypted private demo snapshots and dedicated Testnet account under ignored `private/`. User wallets sign locally; their secret keys never enter the API.

`pnpm smoke:testnet` is a money-moving, all-up Testnet check for dedicated local test identities. It requires at least 5 official **Testnet** USDC in the buyer account and writes actual transaction evidence under `docs/evidence/`. An interrupted run leaves ignored `private/active-smoke.json`; the command refuses another run while it exists. Inspect that run's `docs/evidence/smoke-<run>-*-submission.json` hashes against Testnet RPC/Horizon, confirm each job/vault state and refund any outstanding escrow according to the recorded terms before removing the marker. Do not launch a fresh smoke run to resolve an ambiguous transaction.

`pnpm demo:testnet <unique-run-id>` records a new browser walkthrough with a dedicated locally held Testnet SDK signer and a real 0.50 official test USDC purchase; it requires the hosted provider to be online. The raw WebM and signed-hash state remain ignored under `private/`. An interrupted recording leaves `private/active-demo-recording.json` and refuses another financial recording until the saved funding hash, on-chain job and escrow are reconciled. The command is separate from the read-only `pnpm demo` app startup and does not claim installed-wallet approval. `pnpm demo:reentry-test` checks the duplicate-run guard without network submission.
The recorder's local signer checks the exact buyer source, protocol contract, `create_direct_job` method, reviewed quote bytes, single operation, quote deadline and a 0.2 XLM fee cap before signing. `pnpm demo:signer-test` tests that boundary offline with seven altered transactions and no broadcast.
`pnpm demo:signer-live` applies the guard read-only to job #56's actual confirmed funding XDR and matches its quote to immutable job terms; it signs and sends nothing.
After reviewing and copying the public-only video to `docs/evidence/media/live-testnet-journey-<run-id>.webm`, run `pnpm demo:verify <run-id>` to independently recheck the job, Horizon asset effects, proof bundle and video hash. This read-only command writes a dated public evidence JSON file and sends no transaction.

The deployed API and web projects use Vercel; Neon stores public chain read models and wallet sessions, plus public provider transaction hashes for reconciliation. A separate Vercel Daemon runs the synthetic provider, refreshes the protected index endpoint every 60 seconds, and renews all three seeded commitments before they expire. It proves paid inventory/revenue jobs only; the named timeout demo remains a refund scenario. Its signing key and private snapshots belong only to that provider project. GitHub Actions cannot start a runner because GitHub reports an unresolved account billing lock. The [latest full local and hosted release check](docs/evidence/release-gate-2026-12-20-ba106e9.json) covers source commit `ba106e9`; [PROGRESS.md](PROGRESS.md) records later targeted tests, live transactions and deployments. It does not claim a hosted CI pass. The provider interval remains the active index trigger and a daily Vercel cron is backup.

`pnpm provider:run --watch`, `pnpm agent:listen --vault <id>`, `pnpm agent:run` with the [typed objective flags](docs/AGENT.md), and `pnpm mcp:stdio` run local services with dedicated encrypted Testnet identities. The vault owner can queue an exact template, public scope, threshold, maximum price, quote attempts and run time in the authenticated web app; the agent selects the cheapest fresh compatible quote. `agent:listen` claims those requests using the dedicated local agent identity. The browser and API never receive that private key. Run `pnpm agent:listen --vault <id> --once` to handle at most one queued run. A stop request ends the local runner, but an already submitted transaction must still be reconciled by its original hash. The agent stores each signed transaction hash under ignored `private/agent-runs/` before broadcast; repeating a run ID reconciles that hash rather than creating another job. Use a new run ID only for a separate authorized objective. A leftover `.lock` directory after a crash requires operator inspection of the saved hash and chain state before removal. The local signer inspects the exact Testnet contract call, vault, service, threshold, quote deadline and a 0.2 XLM transaction-fee cap before signing. `pnpm agent:planner-test` tests objective and quote selection, `pnpm agent:signer-test` tests altered transactions offline, and `pnpm agent:signer-verify` independently checks a real guarded purchase and proof-settled job #60.

The [sample MCP configuration](mcp.json) is read-only when launched from the repository root. To enable local money tools, set `BLINDSIGNAL_MCP_AGENT=local-testnet-agent`, `BLINDSIGNAL_MCP_VAULT_ID=<owner-approved vault ID>` and `BLINDSIGNAL_MCP_SERVICE_IDS=<comma-separated approved service IDs>` in the local MCP process environment. The server fails closed if the signer is enabled without this local allowlist. Purchase tools also require an explicit stable `runId` and an on-chain policy-compliant vault. MCP signed hashes are saved under ignored `private/mcp-runs/` before broadcast; repeat calls reconcile rather than respend. `pnpm mcp:signer-policy-test` checks pre-sign denials; `pnpm mcp:signer-verify` independently checks the guarded MCP job #61 without keys or spending.

Read [BUILD.md](BUILD.md) for the target specification, [PROGRESS.md](PROGRESS.md) for verified status, and [third-party notices](THIRD_PARTY_NOTICES.md) for attribution. Application code is GPL-3.0-or-later; the adapted verifier preserves Apache-2.0 attribution.
The [CLI guide](docs/CLI.md) covers discovery, quotes, purchases, status, public receipt verification, refunds, agent demo and same-intent recovery.
The [SDK guide](docs/SDK.md) documents the typed workspace package, signer interface, callbacks and receipt checks.
