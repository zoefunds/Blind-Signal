# BlindSignal progress

## 2026-12-15 — Active implementation ledger

- Read all 1,081 lines of the supplied specification before writing code; preserved it as BUILD.md.
- Workspace was empty; initialized Git without overwriting existing work.
- Live `getNetwork` returned the exact Testnet passphrase and protocolVersion 30.
- Read official Stellar ZK guidance: Circom/Groth16 BN254 is the selected route. No oracle fallback.
- Installed tool inventory: Node 26.0.0, pnpm 9.15.9, Rust/Cargo 1.95.0. Stellar CLI and Circom initially absent.
- Next: pin tools, compile full threshold circuit, generate fresh proofs, deploy immutable verifier and minimal USDC settlement spike.

## Gates

| Phase | Status | Evidence |
|---|---|---|
| 0: real proof + official USDC settlement | PASS (core feasibility) | Full-circuit proof + actual official USDC payout; docs/evidence/spike-settlement-balances.json |
| 1: core protocol | CORE LIVE SMOKE PASS; hardening ongoing | Five host tests + full real protocol smoke b6e6d34d22 |
| 2: provider/prover | HOSTED DEMO WORKER PASS | Job #9 unattended proof and settlement |
| 3: API/indexer/agent/SDK/MCP | LIVE CORE PASS; full acceptance pending | Hosted API/indexer; job #10 autonomous agent; MCP handshake |
| 4: full UX | DEPLOYED; extension signing and complete acceptance pending | Vercel URL, build, browser route/interactions |
| 5: hardening/public deployment | PUBLIC DEPLOYMENT; hardening pending | Vercel frontend/API |
| 6: submission | NOT RUN | |

Public app and final Testnet protocol are deployed. No independent audit or final submission is claimed.

### Phase 0 checkpoint

- User selected https://github.com/zoefunds/Blind-Signal.git and Vercel for frontend/backend. Two incremental commits pushed. GitHub and Vercel CLI authenticated.
- Full circuit compiled: 6,137 nonlinear + 8,023 linear constraints; 8 public signals checked against compiler symbols.
- Single-operator test-only Phase 1/2 ceremony verified; public artifact hashes in circuits/artifacts.manifest.json. No production setup claim.
- 38 real circuit/proof checks passed; seven fresh proofs cover both templates, YES/NO/equality, zero and maximal values. Public-only bundles and timings in docs/evidence.
- Derived official USDC SAC CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA; RPC verified metadata and decimals=7.
- Five dedicated encrypted local testnet identities funded through Friendbot; real USDC trustline transactions recorded. Circle faucet UI accepted buyer request; balance receipt still pending.
- SDK 30 requires Stellar CLI build orchestration: raw cargo WASM build failed correctly; `stellar contract build` passed with CLI 30.0.1.
- First verifier upload submitted; JS SDK 17 returns Uint8Array hashes, so initial polling hash serialization failed. Corrected with Buffer conversion and reconcile original submission before any retry.
- Settlement and live verifier acceptance remain NOT RUN. Full protocol/UI remain pending Phase 0 gate.

### Phase 0 gate passed — subsequent evidence

- Verifier CBNSMGBNVMLPLQO2Q5BNK6FJHIGD4W27QK7PUAN355MSOOCJ7ZV23NVU deployed and accepted full-circuit proof in tx 4c1bf1beeb4a255423dee9733568de7b189324f118f8880af5a263fb895fe798.
- 20 additional live RPC simulations passed (7 valid; 13 negative). These are explicitly simulations, not confirmed failed ledger transactions.
- Buyer received 20 official testnet USDC. Spike funding tx bcb8da68619d75aebc767bd483a588aa187423ef10dcb74ebc41b06a9844aa7f confirmed at ledger 6268724.
- Fresh job-context-bound proof settled tx 3ebcda0a93386eb978124f84b189c3e03bc11f8a1ca2cf99d1d5a37abadd6cf7 at ledger 6268727. Provider +4,900,000 atomic, treasury +100,000, escrow -5,000,000. Tampered job_tag rejected by verifier; replay rejected; balances reconciled.
- Native verifier test passed using seven real proof vectors plus negative signals/scalars/points.
- Published public pinned artifacts at https://github.com/zoefunds/Blind-Signal/releases/tag/phase0-artifacts-v1 (single-operator TESTNET-only setup).
- Core protocol compiles to ~27 KB with registry/snapshots/quotes/escrow/vaults/refunds. Initial host harness failed because SDK now invokes constructor even in deprecated register_contract; harness is being corrected. These core tests are NOT yet passing.
- Requested frontend URL https://blind-signal.vercel.app/ currently returns DEPLOYMENT_NOT_FOUND; no matching project in available Vercel scope. Will create/link target during frontend deployment.
- User requested buyer secret: provided ONLY in ignored owner-readable local private/buyer-wallet.secret.txt. Explicit Git/Docker/Vercel exclusions protect private files. No secret in public evidence.
- Standalone Rust 1.95.0 toolchain installation hit a download race; existing stable reports identical 1.95.0 and builds work with RUSTUP_TOOLCHAIN=stable. Resolve reproducible toolchain install before clean-clone gate.

### Core protocol and backend checkpoint

- Core protocol deployed: CAOCZNKMR52RFHKBYBH4BYA3LSG7KSFA73UQ5IWY4WZDQ4IU7CBKN5KS. Deployment tx 61ab26546673ffbd4806dae8ae3a2ef3ac82eaaadd10f79b7bd16f14b1d1a8cb, ledger 6268792. Real manifest in deployments/testnet.json.
- Three real services/snapshots registered: inventory ID 1, revenue ID 2, explicit timeout scenario ID 3.
- Five host protocol tests pass with explicit auth trees (no mock_all_auths). Isolated test constructor metadata stub clearly labeled; live constructor independently verified on Testnet.
- Full protocol smoke b6e6d34d22 PASSED: inventory YES/NO and revenue YES/NO each paid 0.49/0.01 USDC, tamper/replay simulation rejection, early refund rejection, full direct refund, vault deposit, disallowed/per-job rejection, agent-only authorized purchase and settlement, revocation denial, vault refund preserving gross cap, owner withdrawal. See docs/evidence/latest-smoke.json and referenced public evidence.
- Combined Phase 0 verification+settlement simulation declared 39,975,567 instructions against live 400,000,000 transaction limit (~10%). Verification alone 38,889,884. Fees recorded separately in XLM atomic units.
- Generated TS bindings from actual WASM using JS SDK CLI. Shared typed SDK/config/schemas added; strict typecheck in progress.
- PostgreSQL 16.14 local database `blindsignal` created. Public-only migrations applied. First indexer run ingested 20 events and 15 objects, no history gap. Proof bundles recovered from actual settlement invocation and checked against on-chain digest.
- API implements bounded catalog/quotes/state/receipts/proofs, SEP-53 one-time auth, secure cookies/CSRF/origin controls, durable rate buckets, wallet/funding status, metadata, provider inbox/heartbeat, events/stats/SSE. Integration tests and deployment remain pending.
- Vercel projects `blind-signal` and `blind-signal-api` created in the available user scope. Requested frontend target retained. No live application claimed yet.
- Latest frontend steering accepted: full commercial-quality journey, profiles/settings/notifications/support, responsive design system and real interactive states; no placeholder metrics or transactions.

### Full application frontend checkpoint

- Implemented Next.js application routes for public discovery, service detail/purchase, wallet onboarding, queries/monitor/receipts, provider studio/service wizard/local snapshot manager/inbox/earnings, agent vault creation/management, explorer, profile/preferences/notifications, documentation, support and guided demo.
- Added responsive shared design tokens/components, accessible Radix dialogs, loading/empty/error states, explicit wallet review, pending-hash persistence and read-only recovery. No simulated financial success or fabricated metrics.
- Browser snapshot commitment runs in a local Web Worker; encrypted AES-GCM/PBKDF2 backup is required before publishing the public root. Browser proof generation is not yet implemented; local worker integration is next.
- Strict frontend TypeScript and optimized Next.js production build PASS (25 application routes including dynamic routes). Browser viewport/interaction tests underway; no complete UX acceptance claim yet.
- Neon Free database provisioned through Vercel, migrations and verified metadata applied. Hosted indexer bootstrap ingested 26 actual events / 16 objects, ledger 6269155, no history gap.
- Profile/preferences API and wallet-event notifications added with authenticated mutation/CSRF requirements. API integration tests remain pending.
- Public API Vercel deployment in progress; frontend not yet deployed. Durable hosted worker/scheduling, real wallet manual test, complete security matrix and final handoff remain outstanding.

### Deployed application and live SDK/worker gate

- [Frontend](https://blind-signal.vercel.app/) deployed to the requested Vercel URL; [Fastify API](https://blind-signal-api.vercel.app/healthz) deployed to a second Vercel project. Production same-origin `/api` proxy returned actual catalog and job state. Both production domains are publicly accessible.
- Browser route smoke: 33 route/viewport pairs at 390/768/1440 px all HTTP 200, no page errors or horizontal overflow. Interaction pass: API template filter/search empty state, tier selection, and real public proof re-verification passed; additional 360/1024/1920 px detail routes had no overflow. See docs/evidence/ui.
- Refreshed all three demo service commitments to version 2 with fresh salts and encrypted local backups; on-chain refresh transactions in docs/evidence/refresh-*.json. Old version backups preserved for funded job recovery.
- Shared SDK funded job #8 in tx ec70366afa7e6aa452c075f97bc1638b87f7656d4c0bb1e2151fd9d4105f748a. Local provider worker used v2 private snapshot, verified proof locally, settled tx c18946f6dcead10c878c0efead50f3afee85ab3e59747c6c1f9fed8bcbf259cf. Chain terminal receipt and answer YES confirmed; docs/evidence/sdk-worker-smoke.json.
- Official MCP SDK stdio initialize/tools/list passed. Read tools query actual Testnet contract; optional local dedicated agent tool is policy-gated on-chain. No remote HTTP MCP claim.
- Hosted Vercel index endpoint processed 5 new real events and 20 objects at ledger 6269399, no gap; GitHub Actions five-minute schedule added with token in Vercel and GitHub secrets. Manual dispatch of the GitHub workflow failed at startup before any job was created; scheduled reliability is UNVERIFIED. A once-daily Vercel Hobby cron fallback is being deployed.
- Manual browser Freighter sign-in/trustline/purchase, complete API auth integration suite, provider worker hosted availability, CI clean-clone validation, security review and every BUILD acceptance ID remain outstanding. Frontend transaction UX is implemented but its real extension path is not yet manually verified.

### Wallet authentication and scheduler check

- PostgreSQL-backed local API auth integration passed: one-time challenge, actual Ed25519 SEP-53 signature, invalid signature rejection, replay rejection, session retrieval, CSRF denial, and authorized profile update. Command: `node tests/api/auth.mjs`; test uses an ephemeral public Testnet-format key and stores no secret.
- Public API deployment rebuilt cleanly on Vercel with a daily authenticated cron fallback. GitHub workflow manual dispatch on run 49653807271 concluded `startup_failure` with zero jobs, despite repository Actions being enabled; five-minute indexing is not claimed operational. The protected Vercel index endpoint remains manually verified and the cron configuration has deployed, but the scheduled firing has not yet occurred.

- Transaction observation now validates a confirmed protocol invocation and refreshes the index under a durable lease. Local integration using real settlement tx c18946f6dcead10c878c0efead50f3afee85ab3e59747c6c1f9fed8bcbf259cf returned `indexed:true`; this improves interactive freshness while the five-minute scheduler is unverified.

- Final production read check after deployment: Playwright Chromium at 390×844 loaded https://blind-signal.vercel.app/marketplace with 3 API service cards, no horizontal overflow, and no page errors. API `/readyz` returned HTTP 200 with `ready:true`, Testnet, and index lag 82 ledgers at ledger 6269481. Evidence: docs/evidence/production-check.json. This does not prove wallet extension signing or continuous availability.
# Hosted synthetic provider (2026-12-15)

- Added an isolated Vercel Daemon deployment definition and Docker build that downloads the public proving artifacts from the pinned GitHub release, checks the archive SHA-256, and checks every file against `circuits/artifacts.manifest.json` before startup. No private witness or key is in the image or Git.
- Implemented a production worker that only processes the two known synthetic services. It checks the exact snapshot version/root and local Groth16 verification before attempting settlement. The provider secret and versioned private snapshots are supplied only through the separate provider project's runtime environment.
- Added `provider_submissions` to persist each signed transaction hash before broadcast. A restarted worker reconciles the hash through RPC and does not resubmit an unresolved settlement. Neon migration applied successfully; TypeScript check passed. Deployment and a fresh hosted settlement are still pending verification.
- Provider availability now updates the public `provider_presence` heartbeat table from the worker. A 1 GiB daemon may exhaust Hobby's monthly provisioned-memory quota; monitor the actual Vercel usage.
- First Vercel daemon build reached Docker but the release download returned 404 because the GitHub repository is private. The public proving archive was added to `circuits/artifacts/` as a pinned deployment input. The build script still checks its fixed SHA-256 and each contained artifact. This archive contains no private witness, secret, or ceremony toxic waste.
- **Hosted settlement PASS:** Vercel production daemon deployment `dpl_3YKbKZvUwEST9BmYgmCFDmoxipcE` started and wrote a live Neon heartbeat. Independent buyer script funded job #9 in transaction `0fc065d36fd8437abdf36ddea7ffd2a9597dfff16c5faf374d557c0c5cd9e1b8`; without a local worker, the daemon generated and locally checked a Groth16 proof, then settled official Circle Testnet USDC in transaction `ded9098859f773512655c7245dc0741608ebd4cd1400ca0abd0213a3b177636c`. Receipt shows status 2, answer YES, proof digest `7bc7eb5b28d5eef46c57dd9b86a4252918eef72a08ab6b0c1ec665591baf7973`. Public evidence: `docs/evidence/hosted-provider-smoke.json`.
- Live API `/v1/transactions/observe` accepted the real settlement and refreshed the index (`indexed:true`); `/v1/jobs/9/receipt` returned `proofVerifiedOnChain:true` and both funding/settlement events. `/readyz` showed 2-ledger index lag.
- Redeployed the provider as `dpl_w56ZnXxC6xVQu4qFgHoG2cPoUDkk` with the root API entrypoint excluded, leaving only the daemon and static provider page. Confirmed `/v1/config` returns 404 on the provider domain while the Neon heartbeat continues. `scripts/deploy-provider.sh` restores the normal root Vercel configuration after deployment.
- Frontend route smoke and interaction suites passed at 360, 390, 768, 1024, 1440 and 1920px: no horizontal overflow or browser errors, API-backed filters/search/threshold, and independent verification of an indexed public proof. Root and web TypeScript checks passed.
- Notification read state now uses an indexed ledger watermark; the UI shows New versus Read, disables the action when nothing is unread, and refetches after marking read. Migration applied to hosted Neon. API/frontend deployment of this notification improvement is pending.
- Notification improvement deployed to API `dpl_7w2rRBbSArchzxpdhzHJcxmqGMBT` and frontend `dpl_2ZKUukdWM97RZSznkpiJLaemCiKW` at their required domains. Real wallet-authenticated live test passed with 18 events and read-through ledger 6269678, including job #9. The test signs the one-time challenge with the dedicated Testnet buyer identity and does not expose its secret.
- Hosted indexer interval added to the provider daemon. It calls the API's protected `/internal/index` endpoint every 60 seconds using a new dedicated secret present only in API/provider runtime environments. Code typecheck passed; redeployment and live lag verification remain pending.
- Protected interval deployed to API `dpl_4pJ65L76i5L8SBmogZjwkzeoTVtV` and provider daemon `dpl_DcvKPiEa5d9KxydCLMxiEmUjcKDW`. New provider and indexer heartbeats advanced at the same time (`2026-12-15T22:16:28Z`); live readiness showed 3-ledger lag, and the next-day check still showed 9-ledger lag. This is evidence of continuous indexing without a buyer transaction trigger.
- Added a public provider presence read (`PROVIDER_REPORTED` source, 90-second freshness) and a service-page availability notice with a clear refund caveat. Root and web TypeScript checks pass. Live endpoint and browser validation pending deployment.
- Provider presence deployed to API `dpl_GZCJL7XxSTu8Y5FmC4c554UVEhzw` and frontend `dpl_GYerF1mdxV9pC1Nxcbw1rbkGL5wH`. Live API returned `online:true`, source `PROVIDER_REPORTED`, and a current heartbeat. Playwright against `https://blind-signal.vercel.app/marketplace/1` at 390px and 1440px returned HTTP 200, rendered “Recently active”, had no horizontal overflow, and emitted no page errors.

## 2026-12-16 — Agent and wallet integration

- Chrome wallet connection through the live frontend selected the expected Testnet buyer address and displayed “Wallet connected to Stellar Testnet.” The app initiated an actual one-time message-signature request for profile login. The browser tool cannot inspect or click the extension popup, so user action is pending; message signing and wallet transaction approval are **not** marked manually verified.
- Owner-funded vault #2 confirmed in transaction `2ecb10719656f7f17694ea06f3418cbb4b13775726f4c23ab16c58910179b52f`. Its agent address is a separate encrypted local identity. The deterministic agent CLI selected inventory service #1 at tier 500 under a 0.5 USDC per-job and lifetime cap, then signed job #10 in transaction `b30cc8197bc0a80cf6448d94f0f25853ac79061cd9b24e63d9be0bbeed8bcb7f`. Hosted provider settlement `d504a56c4235d5bfe4754cd190d571b2546a031594f175a870063e2fa9f453ed` returned YES with on-chain proof verification. Vault now has 5,000,000 atomic available, zero pending, and 5,000,000 gross reserved ever against a 5,000,000 cap. `scripts/verify-agent-smoke.ts` passed against fresh RPC and indexed receipt; evidence in `docs/evidence/agent-autonomy-smoke.json` and run trace.
- Reworked the CLI to bind a run ID to deployment/vault/objective and persist the signed hash before broadcast. On restart it reconciles the same RPC transaction and decodes the actual job ID. A real recovery test seeded the already confirmed agent transaction as `resume-job-10`, resumed to the same job #10, and left the chain job count unchanged at 10. Separate run IDs are required for separate purchases. A local lock prevents concurrent same-run submissions; a crash may require manual lock recovery after hash inspection.
- Added `docs/ACCEPTANCE.md` with all 62 mandatory IDs: 26 PASS backed by specific evidence, 36 NOT RUN with exact next checks. The matrix does not infer pass from an implemented button or a simulation alone. Added `docs/SECURITY.md` with trust boundaries, privacy limits, transaction reconciliation, and incident actions.
- Gitleaks 8.30.1 scanned 18 Git commits. Four generic-key alerts were inspected as public SHA-256 digests in the artifact/deployment manifests, suppressed by exact historical fingerprints in `.gitleaksignore`; rerun returned no remaining findings. Full dependency audit, browser secret-sentinel check and independent contract audit remain outstanding. Repository visibility is still private.
- Extended the PostgreSQL-backed API auth integration with expired challenge, changed wallet/domain, wrong origin, logout/session revocation, and metadata canonical/XSS/oversize/scope-hash checks. Fresh local API on port 3042 passed all 14 reported assertions (`TEST_API_ORIGIN=http://127.0.0.1:3042 node --import=tsx tests/api/auth.mjs`). API metadata now rejects angle-bracket HTML markup in public title, description and scope labels. Acceptance B01/B02 changed to PASS; hosted redeployment remains pending.
- Validation deployed to API `dpl_ALe9mFxCDqoTYHJp9AvxNH93gabs`. A real wallet-authenticated live API test confirmed 20 indexed notifications, updated read watermark 6272658, and HTTP 400 with `HTML_MARKUP_NOT_ALLOWED` on public metadata title. `/readyz` remained true with 10-ledger lag. Gitleaks reran across 20 commits with no findings after the exact digest exceptions.
- Acceptance B03 passed against an isolated local PostgreSQL database indexed from the real Testnet deployment. The indexer first stored 37 events, 23 objects and 8 proof bundles. Rewinding its cursor replayed all 37 events; event, object, proof and settled job #10 receipt digests were unchanged. Restarting from the new saved cursor read zero events. No coverage gap or duplicate payout occurred. See `docs/evidence/indexer-replay.json` and `scripts/test-indexer-replay.ts`.
- Acceptance B04 passed in the same isolated database: an 11-minute index heartbeat delay labels public reads stale and readiness 503; an event coverage gap also returns 503. An injected RPC outage makes readiness and authoritative quotes return 503. Indexed event/object/proof counts stayed unchanged. API readiness now checks heartbeat and coverage as well as ledger lag. See `docs/evidence/indexer-stale.json`. Deployed to Vercel API `dpl_pCL23fAzseNcxfkkzqMLbGMeVnbj`; live `/readyz` returned `ready:true`, 6-ledger lag, `indexStale:false`, and `coverageGap:false` at ledger 6272922.
- Acceptance U04 automated accessibility and 360px responsive audit passed across all 25 frontend routes: zero axe WCAG A/AA violations or horizontal overflow. The audit initially found a scrollable API table that could not receive keyboard focus; its wrapper and the other horizontally scrollable tables now have labeled focusable regions. The mobile drawer previously allowed keyboard focus into offscreen links; closed links are now hidden from focus, and the open drawer moves, wraps and restores focus on Escape. Web TypeScript and Vercel production build passed. Frontend deployment `dpl_3irRtzbptXM3GHxuUPMU9kW6faCW` is aliased at `https://blind-signal.vercel.app`; the same 25-route audit passed against that live domain. Evidence in `docs/evidence/ui/accessibility.json`. Manual screen-reader review remains a polish task.
- A live DOM link crawl across the 25 routes found 24 unique internal destinations, all HTTP 200. External source, issue and evidence links still point at the private GitHub repository; they require a reviewed public release to work for visitors, so U01 remains open.
- Dependency/security check: Gitleaks scanned 26 commits with no remaining findings. `pnpm audit` found high `ws` and moderate `semver` transitive advisories; patched overrides `ws@8.23.0` and `semver@7.8.6` brought both all-dependency and production scans below the moderate threshold. One low `elliptic` advisory remains without a listed patch. Frozen install, root/web TypeScript, all 38 real circuit/proof checks and 12-identifier license inventory passed. See `docs/evidence/dependency-audit.json` and `THIRD_PARTY_NOTICES.md`. Full CI, contract audit, and public repository release remain open.
- Public source release: inspected tracked and historical filenames plus the proving archive; no private file names were present. All six pinned artifact hashes verified. Live SDK re-read the exact Testnet protocol, verifier and Circle USDC asset at ledger 6273064. After the 26-commit Gitleaks scan, the repository became public at `https://github.com/zoefunds/Blind-Signal`; unauthenticated source, new-issue and evidence links returned HTTP 200. Acceptance O02 passed; evidence in `docs/evidence/public-release.json`. The hackathon submission and remaining acceptance cases remain open.
- Acceptance B07 passed with 48 rejected local Fastify requests in the isolated PostgreSQL database. The sweep found malformed decimal IDs such as `1.0` could throw during Zod refinement and surface as 503; shared `Id`, `Atomic` and `Field` schemas now guard `BigInt` conversion and return typed validation errors. Invalid filters, quotes, metadata, missing sessions and protected index control returned expected 400/401/403/404 responses; indexed and protected table counts stayed unchanged. Evidence in `docs/evidence/api-rejections.json`. Deployed to Vercel API `dpl_5AEg3dZD5cutxrtY2hq63usa2SGd`; live `/v1/jobs/1.0` returned `VALIDATION_ERROR` HTTP 400 and `/readyz` remained true with 3-ledger lag at ledger 6273106.

