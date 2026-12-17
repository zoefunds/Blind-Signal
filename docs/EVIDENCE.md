# BlindSignal evidence ledger

Observed on 2026-12-16 and updated 2026-12-17. This is public Testnet evidence, not a claim of mainnet readiness or a completed hackathon submission. Recheck RPC and the [deployment manifest](../deployments/testnet.json) after any Testnet reset.

## Deployed system

- Network: Stellar Testnet, passphrase `Test SDF Network ; September 2015`.
- Protocol: [`CAOCZNKMR52RFHKBYBH4BYA3LSG7KSFA73UQ5IWY4WZDQ4IU7CBKN5KS`](https://stellar.expert/explorer/testnet/contract/CAOCZNKMR52RFHKBYBH4BYA3LSG7KSFA73UQ5IWY4WZDQ4IU7CBKN5KS).
- Immutable Groth16 verifier: [`CBNSMGBNVMLPLQO2Q5BNK6FJHIGD4W27QK7PUAN355MSOOCJ7ZV23NVU`](https://stellar.expert/explorer/testnet/contract/CBNSMGBNVMLPLQO2Q5BNK6FJHIGD4W27QK7PUAN355MSOOCJ7ZV23NVU).
- Official Testnet USDC identity, derived SAC, artifact hashes and deployment transactions are in the manifest. The circuit-specific setup is single-operator Testnet-only and has not been audited.

## Confirmed core transactions

Each hash below returned `SUCCESS` from `getTransaction` on `https://soroban-testnet.stellar.org` on 2026-12-16, recorded in the [RPC recheck](evidence/core-tx-recheck-2026-12-16.json). The [core smoke report](evidence/smoke-b6e6d34d22.json) records before/after atomic USDC balances and measured proof times. The specific transaction JSON files are linked in the last column.

| Demonstration | Job | Testnet transaction | Ledger | Recorded result |
| --- | ---: | --- | ---: | --- |
| Inventory YES settlement | 1 | [1616bfdd…485c71](https://stellar.expert/explorer/testnet/tx/1616bfdd4501eae77f9a241cf524e4d43a203d1c0860bfb98750b8b847485c71) | 6268822 | [Settlement](evidence/smoke-b6e6d34d22-inventory-yes-settle.json) |
| Inventory NO settlement | 2 | [d8e40be0…ce456](https://stellar.expert/explorer/testnet/tx/d8e40be07e8233196b9fa3414d8777e429439d32ec15524610d21b39499ce456) | 6268829 | [Settlement](evidence/smoke-b6e6d34d22-inventory-no-settle.json) |
| Revenue YES settlement | 3 | [c4aef613…25ee](https://stellar.expert/explorer/testnet/tx/c4aef61326d8add75adb814b238e01260e96cc17cc9bc292af5b52631cea25ee) | 6268835 | [Settlement](evidence/smoke-b6e6d34d22-revenue-yes-settle.json) |
| Revenue NO settlement | 4 | [e8641834…ea6e](https://stellar.expert/explorer/testnet/tx/e8641834a041dd194a258c8c1ab1af8db1a5185f04846bded4c509faa826ea6e) | 6268842 | [Settlement](evidence/smoke-b6e6d34d22-revenue-no-settle.json) |
| Full direct refund | 5 | [9ca5b983…0b6](https://stellar.expert/explorer/testnet/tx/9ca5b9830dba4d5dd208b958d8c3a6aa52fd97ec5342afaf0bb224da90f3a0b6) | 6268854 | [Refund](evidence/smoke-b6e6d34d22-refund.json) |
| Agent job settlement | 6 | [83d57974…9b7](https://stellar.expert/explorer/testnet/tx/83d5797498316c728b81779fff54057dcbba3584116a680234dacb81913c09b7) | 6268865 | [Settlement](evidence/smoke-b6e6d34d22-agent-settle.json) |

Inventory YES/NO, revenue YES/NO and agent proofs took 800, 566, 650, 595 and 1,029 ms respectively in that smoke run. These are observed local proving times, not guaranteed latency. Corrupted proof, replay, early refund and agent-policy denials in the smoke report were **rejected simulations**; they are not presented as confirmed failed ledger transactions.

The [hosted provider report](evidence/hosted-provider-smoke.json) records a separately funded job #9 and unattended proof-conditioned settlement by the Vercel daemon. The [autonomous agent report](evidence/agent-autonomy-smoke.json) records vault #2, separate agent-signed job #10, on-chain verified settlement and the gross budget accounting. [Job #10's public receipt](https://blind-signal.vercel.app/receipts/10) allows independent proof re-verification.

## Current synthetic snapshot rotation

On December 17, the isolated provider daemon published inventory and revenue snapshot v4 before their 86,400-second age limit, then proved and settled one newly funded job per template. [The public rotation evidence](evidence/provider-auto-rotation-2026-12-17.json) checks the two publication hashes, exact on-chain roots against locally reconstructed private commitments, fresh v4 quotes, four confirmed funding/settlement transactions, public proof bundles and the deployed verifier. The provider daemon was restarted with its normal six-hour refresh lead before revenue job #43; it reconstructed that snapshot and settled without an uploaded private backup. The public [inventory receipt #42](https://blind-signal.vercel.app/receipts/42) and [revenue receipt #43](https://blind-signal.vercel.app/receipts/43) can be checked independently. [The timeout-only v5 rotation](evidence/timeout-rotation-2026-12-17.json) then renewed the explicit refund scenario; job #44 funded from v5 and returned the full 0.50 official Testnet USDC to its original buyer after expiry, without a provider proof. These CLI purchases used an ignored local Testnet buyer identity, not an installed browser-wallet approval.

## Recent MCP end-to-end transactions

The [MCP request run](evidence/mcp-request-live.json) created capped vault #10, rejected mismatched expected price and snapshot version before signing, funded job #34 with the delegated agent, and reconciled the same funding hash on repeat. The hosted provider settled it with a real proof; the [job #34 receipt](https://blind-signal.vercel.app/receipts/34) passed mobile browser-side digest and native verifier checks. The [MCP refund run](evidence/mcp-refund-live.json) funded timeout job #33, then refunded it through `refund_expired_query` after expiry. The buyer's official Testnet USDC balance moved from 28.5 to 28.0 and back to 28.5; replay reused both original hashes and left the job count unchanged. [Independent RPC recheck](evidence/mcp-live-rpc-recheck-2026-12-16.json) returned `SUCCESS` for all five transactions below.

A December 17 continuity check exposed a provider witness-input bug after snapshot rotation: the worker passed the rotation lineage field to Circom, which rejected the undeclared signal. [Job #45](evidence/provider-continuity-failure-2026-12-17.json) remained funded until expiry and its full 0.50 official test USDC escrow was returned to the original buyer in a Horizon-confirmed refund. After narrowing the witness to declared circuit inputs, the Vercel daemon settled fresh [job #46](evidence/provider-continuity-post-fix-2026-12-17.json) against the same inventory v4 root. Horizon confirms the buyer funding and provider settlement hashes, and the public proof bundle independently verifies against the deployed job and verifier. The [rotated witness regression](evidence/provider-rotated-witness-regression.json) uses synthetic inputs to reproduce the metadata rejection and then generates and verifies a real Groth16 proof. These purchases used an ignored local Testnet identity, not an installed browser-wallet approval.

The final provider image with the shared witness helper (`dpl_BjDMSMiNLtXPiVzfWiPDVD1HfjFF`) then settled a second fresh [job #47](evidence/provider-continuity-final-helper-2026-12-17.json) against inventory v4. Its [hosted receipt](evidence/ui/continuity-job-47-receipt.json) independently verified the proof at mobile and desktop widths. This confirms the code left deployed, rather than relying only on the preceding one-line hotfix deployment.

| Action | Transaction | Ledger |
| --- | --- | ---: |
| Fund timeout job #33 | [a2f42ab7…24a88](https://stellar.expert/explorer/testnet/tx/a2f42ab752e373f7ecce7e2ddd733a201b25875dda89ee4d1c1409fb7fc24a88) | 6284051 |
| MCP refund job #33 | [23306043…35ccd](https://stellar.expert/explorer/testnet/tx/23306043b912ffebf6f8642eeabc16804a5ce4c579b059aadb11dda47ae35ccd) | 6284060 |
| Create capped vault #10 | [89d9624b…a22d9](https://stellar.expert/explorer/testnet/tx/89d9624b7f3cea047cf1d4fecfcb5612c4424713d228d0cfafb961f8fa3a22d9) | 6284096 |
| MCP agent funds job #34 | [838900f8…ab19](https://stellar.expert/explorer/testnet/tx/838900f8bee6f4529e9137f51733fcd52445dfa7163dd486d33a3f380bf5ab19) | 6284104 |
| Provider proof settlement #34 | [16507463…abaf](https://stellar.expert/explorer/testnet/tx/16507463b5226bc5615a7b6651bb92dea764484db82b249276cc4bbbc8a2abaf) | 6284107 |

## Deployed frontend buyer transaction

The [live UI wallet-bridge run](evidence/ui/live-wallet-bridge.json) exercised the deployed mobile frontend: wallet connection, signed-message authentication, quote review, a browser-originated 0.50 official Testnet USDC purchase, job tracking and independent proof verification on [receipt #35](https://blind-signal.vercel.app/receipts/35). A dedicated test key stayed in the Node harness; the page received Freighter-shaped responses but no key. The Node signer enforced the exact Testnet contract, buyer, `create_direct_job` method, inventory service, 1,000-unit threshold and 5,000,000-atomic price before signing. It persisted the original hash before returning the signature. Replay reconciled that hash without creating another job. This is strong UI integration evidence, **not** an installed Freighter extension pass.

| Action | Transaction | Ledger | Result |
| --- | --- | ---: | --- |
| Frontend funds job #35 | [9b2e1eac…2ba19](https://stellar.expert/explorer/testnet/tx/9b2e1eacec06484f396d2f7b307b7c8608475c4d4382abd3d43bd3203fe2ba19) | 6284256 | 0.50 official Testnet USDC escrow |
| Provider settles NO proof | [2ba0bc6e…11def](https://stellar.expert/explorer/testnet/tx/2ba0bc6e5b4c36b379c23f7f36cef4db10eaf5c6d313f7792b652bea76511def) | 6284258 | Native proof verification and payout |

The [live UI timeout run](evidence/ui/live-refund-bridge.json) then exercised the other browser branch using the same isolated Node-held test key. The frontend funded job #36, displayed and reloaded its funded monitor, waited for the contract expiry, signed `refund_job`, and displayed the terminal refund with both transaction links. The first test process expected a success modal that the refreshed terminal page had already replaced; the corrected replay verified that page and the original hashes without any new job. The official USDC balance returned to its 275,000,000-atomic starting value.

On 2026-12-17, the [provider browser proof run](evidence/ui/live-browser-proof.json) generated a fresh Groth16 proof in a Web Worker from the encrypted local service #7 backup and pinned static artifacts. The deployed UI passed only the public proof to a wallet-sign review; an isolated Node-held Testnet provider key answered the wallet request. Job #38 funded in [3d60e4ef…8774ba](https://stellar.expert/explorer/testnet/tx/3d60e4ef374da4bd5f29a59c478d5560bc96a487930d1ce69d67235f848774ba) (ledger 6288037) and settled in [6a5777e7…58f285](https://stellar.expert/explorer/testnet/tx/6a5777e7edead4cd7e97827dc6fa3502d33d7276a5b8578b1f56897f3758f285) (ledger 6288044). Buyer, provider and treasury official USDC changed by −5,000,000, +4,900,000 and +100,000 atomic units; protocol SAC balance returned to 20,000,000. The test service was deactivated again. This is real browser proof and settlement evidence, not an installed Freighter approval.

On 2026-12-17, seeded snapshots reached the contract's 86,400-second age limit and the hosted marketplace correctly disabled purchase. New encrypted versions were staged locally, streamed to the isolated Vercel provider environment, and the provider daemon was redeployed as `dpl_4pWEpic8nxDdFNB9hGeu79Mdgg5x`. Its one instance was ready and its public heartbeat resumed before [inventory v3](evidence/refresh-ec96b3973762-inventory-v3.json), [revenue v3](evidence/refresh-ec96b3973762-revenue-v3.json), and [timeout v4](evidence/refresh-ec96b3973762-timeout-v4.json) were published on Testnet in ledgers 6288291, 6288293, and 6288295. [Fresh hosted settlement](evidence/provider-refresh-v3-live.json) funded job #39 in [9ea8b757…2827d](https://stellar.expert/explorer/testnet/tx/9ea8b75759e24d22852201b9dc9207d5a4c19a89a8c95190c6a86a79c962827d) (ledger 6288306) and the daemon settled it with a real proof in [ce167f26…06ea](https://stellar.expert/explorer/testnet/tx/ce167f261cad281219985e211023735a61ea6905e84646ff8194e9cb62b306ea) (ledger 6288308). Exact official USDC atomic deltas were buyer −5,000,000, provider +4,900,000, treasury +100,000, and protocol escrow unchanged; one provider proof lease was observed and released.

The [live privacy sentinel](evidence/privacy-sentinel.json) used Vercel CLI 69.4.0 to retrieve actual daemon runtime logs after final helper deployment and job #47. It checked six locally held secret keys, 20 encrypted snapshots, five long private totals, 47 public API/RPC/browser payloads through job #47, 443 hosted database rows, 532 tracked files, 79 daemon log entries, and one API log entry. No secret sentinel or private field name appeared. Daemon application log keys matched the public stage schema and no long individual private slot value appeared. This is an observed deployment and retention-window check, not a claim about logs outside the sampled window.

The [hosted wallet balance guard](evidence/ui/wallet-balance-guards-2026-12-17.json) read live Horizon-backed status for an account with an official Circle Testnet USDC trustline and zero USDC, then showed an actionable funding error before a signing request. A separate funded Testnet account reached purchase review with no automatic signature or transfer. An isolated wallet refusal after valid review left no pending hash or broadcast. Rejected access and wrong-network guards still passed. This used a legacy Freighter message harness; installed extension rejection and wrong-network cases remain unverified.

The [marketplace freshness check](evidence/ui/marketplace-freshness-2026-12-17.json) found a missing latest snapshot in the indexed service list, added the indexed snapshot join, and verified that all three deployed Testnet service cards display their actual snapshot version, observation time, freshness, and 16-slot coverage at 390px with no page errors. Purchase quotes still read authoritative RPC state.

The [stale-snapshot recovery check](evidence/ui/stale-snapshot-recovery-2026-12-17.json) found that a disabled purchase also disabled the button for a previously saved transaction hash. The deployed fix keeps “Resume transaction” available after snapshot expiry. An isolated browser status fixture verified unknown status retains the original hash and confirmed failure clears it without signing or broadcasting. The CI browser job now targets its locally built web/API instead of mixing local and hosted origins; mutable live-balance checks remain in the separate hosted wallet run.

The [provider heartbeat monitor check](evidence/ui/provider-heartbeat-monitor.json) exercises the deployed job page with an isolated pending-state and heartbeat response derived from real settled Testnet job #42. The page says “Awaiting provider proof” until a fresh report supports a proving claim, distinguishes a recent self-reported heartbeat from confirmed settlement, shows a ledger-based refund hint, and explains an offline provider. A separate isolated refunded-state fixture checks terminal copy. The 320px and 390px screenshots show the warning badge within its card; no real provider outage or new financial transaction is claimed.

The [2026-12-17 local release gate](evidence/local-gate-2026-12-17.json) reran pinned artifacts, real proof checks, native contract tests, TypeScript, production build, hosted UI and accessibility, live deployment verification, a production dependency audit, and a 115-commit Gitleaks scan. All required local commands passed. The audit reports one unpatched low-severity `elliptic` advisory through `circomlibjs`/`ethers`; no high or critical production findings. GitHub Actions executed no steps because of the repository owner billing lock.

| Action | Transaction | Ledger | Result |
| --- | --- | ---: | --- |
| Frontend funds timeout job #36 | [e2b997a3…c460c8](https://stellar.expert/explorer/testnet/tx/e2b997a3f0131b8d143b0bd5c101ce6421926cca73abc0caf46b0ec2e4c460c8) | 6284332 | 0.50 official Testnet USDC escrow |
| Frontend refunds job #36 | [1a619373…86a6d9](https://stellar.expert/explorer/testnet/tx/1a619373b5b385f2cd817545e85471a285625de5ffd562d63f28b46c9f86a6d9) | 6284341 | Full escrow to original buyer |

## Installed Varial buyer purchase — December 17, 2026

The user personally approved job #51 through the installed Varial extension in Chrome after reviewing the exact Test Net, buyer, `create_direct_job` contract call, service #1, threshold 1,000, snapshot v4 and 0.50 official Testnet USDC price. An earlier quote expired while the wallet was being unlocked; the frontend refused to submit that stale transaction and required a fresh review. Public [purchase evidence](evidence/ui/installed-varial-purchase-job-51-2026-12-17.json) separates this installed-wallet transaction from prior isolated signer bridges.

| Action | Transaction | Ledger | Public result |
| --- | --- | ---: | --- |
| Varial-approved buyer funding | [1e6b7dcf…816842c](https://stellar.expert/explorer/testnet/tx/1e6b7dcf975eabadfd1adb899caab38957d9e6c921d82fdfe0922c4f1816842c) | 6302083 | Buyer debited 0.50 official Testnet USDC; contract escrow credited 0.50 |
| Hosted provider NO-proof settlement | [5a0bbdbf…b6400e6](https://stellar.expert/explorer/testnet/tx/5a0bbdbf81fea16d2bbab75aa58b0eed04f94565b619ca993c64a6e59b6400e6) | 6302086 | Contract credited 0.49 official Testnet USDC to provider and 0.01 to treasury |

The deployed core's job #51 status is settled with answer NO. `pnpm provider:observe-live` checked both Horizon transaction sources and indexed event bindings, then independently verified the public Groth16 bundle against the pinned verification key and deployed native verifier. The installed browser's [public receipt #51](https://blind-signal.vercel.app/receipts/51) also passed its independent verification action; the [390px capture](evidence/ui/installed-varial-job-51-receipt-390.png) had no overflow or page errors. The hosted provider used its own daemon signer, so provider-side installed-wallet approval remains a separate acceptance gap.

## Build and UI verification

The [local release gate](evidence/local-gate-2026-12-16.json) records six verified artifact hashes, 38 circuit/proof checks, eight native Rust tests, zero high/critical production dependency findings, TypeScript and production build passes, 33 deployed route/viewport checks, 25 browser interactions, isolated wallet/recovery guards and accessibility scans on 25 routes. [Indexer catch-up](evidence/indexer-catchup-2026-12-16.json) and [paginated replay](evidence/indexer-replay-pagination.json) used a disposable PostgreSQL database and actual Testnet events; 115 events and 18 public proof bundles were recovered without a coverage gap.

The [acceptance matrix](ACCEPTANCE.md) lists the remaining installed-wallet and hosted CI checks; [the wallet checklist](MANUAL_WALLET_ACCEPTANCE.md) states the exact live actions and public evidence needed. GitHub Actions has executed zero steps because of an unresolved owner-account billing lock, documented in the [CI evidence](evidence/ci-gate-2026-12-16.json). Local tests and Vercel builds do not claim a hosted GitHub CI pass.
