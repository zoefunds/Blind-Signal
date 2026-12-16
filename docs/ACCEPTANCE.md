# Mandatory acceptance matrix

Status is based on current evidence, not implementation intent. `PASS` means the whole stated scenario has evidence; `NOT RUN` can include partial implementation. Negative RPC simulations are identified as simulations. Money checks require chain state and balances, not a success toast.

| ID | Scenario | Status | Evidence or required check |
|---|---|---|---|
| N01 | RPC `getNetwork` + manifest | PASS | [Network check](evidence/network-settings.json); [deployment manifest](../deployments/testnet.json); [verifier deployment](evidence/verifier-deployment.json). |
| N02 | Mainnet/futurenet wallet or RPC | NOT RUN | Switch Freighter to Mainnet/Futurenet; attempt each write and assert no signature submission. Repeat against wrong RPC. |
| N03 | Unfunded account | PASS | [Dedicated account setup](evidence/accounts.json) used Friendbot for Testnet XLM; no USDC claim. |
| N04 | USDC trustline absent | NOT RUN | Use an installed Freighter account without the trustline; sign changeTrust, then refresh Horizon balance and test Circle guidance. |
| N05 | Spoofed asset/same symbol | NOT RUN | Submit spoofed USDC issuer/symbol calls in simulation; compare token and escrow balances before/after. |
| Z01 | Inventory true/false/equality | PASS | [Circuit vectors](evidence/circuit-tests.json) and [live verifier simulations](evidence/live-verifier-tests.json): YES, NO, equality. |
| Z02 | Revenue true/false | PASS | [Circuit vectors](evidence/circuit-tests.json) and [live verifier simulations](evidence/live-verifier-tests.json): revenue YES/NO. |
| Z03 | Every slot/range | PASS | [38 circuit checks](evidence/circuit-tests.json): every slot, negative/overflow, zero and maximum. |
| Z04 | Root mismatch or modified slot/salt | PASS | [Circuit checks](evidence/circuit-tests.json): all slot changes and salt change reject. |
| Z05 | Changed public threshold/answer/root/context/template/version/scope | PASS | [Circuit checks](evidence/circuit-tests.json) and [8 changed-signal RPC simulations](evidence/live-verifier-tests.json). |
| Z06 | Wrong circuit VK/proof bytes/point format/noncanonical scalar | PASS | [Job #16 negative-core sweep](evidence/core-invalid-proofs.json): valid pinned proof passed the deployed-core simulation; alternate-key proof, changed proof byte, malformed curve point, wrong G2 order, noncanonical scalar and wrong signal count were rejected by deployed-core simulations. The 255-byte proof was rejected by the generated `BytesN<256>` ABI before RPC submission. Buyer, provider and escrow SAC balances were unchanged across invalid simulations. The funded test job was refunded on Testnet. |
| Z07 | Off-chain & on-chain encoding | PASS | [Pinned public signal order](../circuits/artifacts.manifest.json); [real verifier proof](evidence/verifier-valid-proof.json) and [settlement](evidence/spike-settlement-balances.json). |
| Z08 | Cross-job/cross-deployment replay | PASS | [Core smoke](evidence/latest-smoke.json) replay rejection simulation; no second payout. |
| Z09 | Live verification resource budget | PASS | [Live verifier resource results](evidence/live-verifier-tests.json) and [confirmed settlement](evidence/spike-settlement-balances.json). |
| Z10 | Privacy sentinel | NOT RUN | [Partial sentinel scan](evidence/privacy-sentinel.json): 3 private snapshot salts and whole witness arrays absent from 14 public API/RPC/browser payloads and 279 tracked files. Hosted daemon log retrieval returned zero entries; log scan and per-slot literal review remain open. |
| R01 | Provider/service registration | PASS | [Provider registration](evidence/seed-provider.json) and [service registration](evidence/seed-inventory-service.json); on-chain metadata hash. |
| R02 | Nonowner update/publish | PASS | [Owner authorization test](evidence/provider-ownership.json): four buyer-signed Testnet transactions for provider metadata, service price, service activation and snapshot publication all reached `FAILED`. Each prepared invocation required the provider address authorization, which the buyer could not supply. Public Horizon confirms all four failures; provider, service, snapshot and counters stayed unchanged. |
| R03 | Snapshot version increment / future or stale timestamp | PASS | [Snapshot rules test](evidence/snapshot-rules.json): duplicate/skipped versions, future and zero observation timestamps rejected as `Invalid #3`; exact next version passed simulation. An isolated service #4 registered a provider-declared observation older than its 30-second max age; funded-job simulation rejected it as `SnapshotOld #7`. Three real Testnet transactions created, published and deactivated the isolated service; public demo service #1 and job counters were unchanged. |
| R04 | Updated price/latest snapshot after quote | NOT RUN | Quote, then change price/snapshot; old quote must fail while a preexisting funded job keeps original terms. |
| R05 | Service deactivated | NOT RUN | Deactivate service; reject new job and settle/refund an older funded job. |
| E01 | Direct purchase 0.50 USDC | PASS | [Full protocol smoke](evidence/latest-smoke.json) and [funding transaction](evidence/smoke-b6e6d34d22-inventory-yes-fund.json). |
| E02 | Valid YES settlement | PASS | [YES settlement and balances](evidence/smoke-b6e6d34d22-inventory-yes-settle.json). |
| E03 | Valid NO settlement | PASS | [NO settlement](evidence/smoke-b6e6d34d22-inventory-no-settle.json); same payout split. |
| E04 | Invalid/tampered proof | PASS | [Invalid-proof simulation](evidence/latest-smoke.json); funded state and balances checked in smoke. Simulation, not a failed ledger transaction. |
| E05 | Unauthorized settlement | NOT RUN | Simulate settlement by a different signer with a valid proof; compare job and USDC balances. |
| E06 | Replay same settled job | PASS | [Replay rejection simulation](evidence/latest-smoke.json); no second payout. |
| E07 | Early refund | PASS | [Early-refund rejection simulation](evidence/latest-smoke.json). |
| E08 | Expired direct job | PASS | [Expired direct refund](evidence/smoke-b6e6d34d22-refund.json). |
| E09 | Refund vs settle boundary race | NOT RUN | Submit settlement/refund at deadline from separate signers; confirm exactly one terminal result. |
| E10 | Failed SAC transfer/trustline | NOT RUN | Remove/freeze relevant trustline in isolated test accounts; show atomic rollback and eventual recovery. |
| E11 | Rounding, zero/negative/overflow | NOT RUN | Exercise zero, negative, overflowing amounts and fee rounding against contract; compare accounting. |
| E12 | Accounting invariant | NOT RUN | Run property/concurrent operation sequences and assert liabilities never exceed contract SAC balance. |
| A01 | Owner creates vault/deposits | PASS | [Owner vault creation](evidence/agent-vault-smoke.json) and [chain accounting](evidence/agent-autonomy-smoke.json). |
| A02 | Agent authorized job | PASS | [Agent-signed job and settlement](evidence/agent-autonomy-smoke.json). |
| A03 | Disallowed service | PASS | [Disallowed-service rejection simulation](evidence/latest-smoke.json); balances checked. |
| A04 | Over per-job / cumulative cap | PASS | [Live per-job simulation](evidence/agent-per-job-cap.json) rejected a 5,000,000-atomic quote against vault #6's 1,000,000-atomic per-job limit with `PerJobLimit #17`. [Cumulative simulation](evidence/agent-cumulative-cap.json) rejected a second allocation despite available funds. [Competing signed Testnet jobs](evidence/agent-competing-cap.json) were both prepared against vault #7's original state; the first funded job #13 in ledger 6274015, the second failed in ledger 6274016 with on-chain diagnostic `GrossCap #18`, leaving one job and gross allocation exactly at the cap. [Browser receipt](evidence/ui/agent-competing-receipt.json) later independently verified the successful job's hosted proof settlement. |
| A05 | Vault insufficient available | PASS | [Live Testnet vault #5](evidence/agent-available.json) was created with zero deposit and 10,000,000 atomic gross cap in transaction `e20425285c643c2813d7ab0f68543c3c21c5c954d119293e8410aa535a780f80`. A 5,000,000 atomic job simulation returned contract `Available #19`; vault and job count remained unchanged. |
| A06 | Agent revoked or expired | NOT RUN | Test expired agent separately and settlement/refund of a funded job after revoke/expiry. |
| A07 | Agent attempts withdrawal/revocation/deposit as owner | PASS | [Vault owner-boundary test](evidence/agent-owner-boundary.json): agent-signed deposit, withdrawal and revocation transactions on vault #7 all reached `FAILED` on Testnet. Prepared invocations required the owner address, which the agent could not sign for. Vault, accounting and counters were unchanged; public Horizon confirms all three failures. |
| A08 | Vault expired-job refund | PASS | [Vault refund with unchanged gross allocation](evidence/smoke-b6e6d34d22-vault-refund.json). |
| A09 | Owner withdraw after revoke/expiry | PASS | [Owner withdrawal after revoke](evidence/smoke-b6e6d34d22-withdraw.json). |
| A10 | Deterministic agent end-to-end | PASS | [Deterministic agent trace](evidence/agent-run-b3975335e78d5b91.json) and [independent verification](evidence/agent-autonomy-smoke.json). |
| A11 | Agent prompt injection or malformed tool request | PASS | [Live MCP hostile-input test](evidence/mcp-hostile-input.json): 12 malformed or injected arguments rejected before the handler; Testnet job count remained 12 and no signing intent file appeared. Purchase schema rejects unknown fields. |
| B01 | Auth nonce replay/expired/altered | PASS | `TEST_API_ORIGIN=http://127.0.0.1:3042 node --import=tsx tests/api/auth.mjs`: real Ed25519 challenge, replay, expiry, changed address/domain, invalid signature, wrong origin, CSRF and logout. |
| B02 | Metadata XSS/oversize | PASS | Same PostgreSQL-backed integration: canonical hash/readback; HTML markup, oversized description and wrong scope hash return 400. |
| B03 | Event replay/cursor restart | PASS | [Isolated PostgreSQL replay](evidence/indexer-replay.json): 37 real Testnet events replayed with identical event, object, proof and job #10 receipt digests; saved-cursor restart read zero duplicate events. |
| B04 | Index stale/RPC outage | PASS | [Isolated stale/outage test](evidence/indexer-stale.json): stale heartbeat marks reads stale and readiness 503; coverage gap and RPC outage return 503; authoritative quote refuses RPC outage; indexed counts unchanged. |
| B05 | Pending/duplicate/ambiguous submission | PASS | [Real RPC-accepted timeout and recovery](evidence/mcp-ambiguous-smoke.json): signed hash persisted before broadcast, injected post-acceptance response timeout, zero recovery broadcasts, same job on repeat, concurrent same-run lock denial; hosted proof settlement and USDC receipt confirmed. [Unknown hash test](evidence/mcp-recovery.json) stayed pending. |
| B06 | Network reset/storage archive | NOT RUN | Simulate reset/archive in isolated environment; verify fail-closed recovery procedure. |
| B07 | API invalid args/unauthorized run | PASS | [48 isolated API rejections](evidence/api-rejections.json): malformed identifiers, quote inputs, filters, auth and internal index control returned typed 400/401/403/404 responses; protected database counts unchanged. A malformed decimal ID bug found during the sweep was fixed in shared numeric schemas. |
| B08 | Demo rate limit/concurrency | NOT RUN | [Partial isolated load test](evidence/rate-and-lease.json): 180/min general and 15/min auth limits enforced; 12 simultaneous provider settlement reservations yielded one winner. Concurrent real provider jobs and hosted capacity cap remain untested. |
| U01 | All routes, all buttons | NOT RUN | [Hosted control inventory](evidence/ui/control-inventory.json) found zero unlabeled controls or empty links across 25 routes (121 buttons, 498 links counted across route views). Action handlers, forms, filters and wallet-gated flows still need click testing. |
| U02 | Wallet reject/wrong network/insufficient funds | NOT RUN | Reject Freighter sign, switch network, and use low-balance account; verify actionable errors. |
| U03 | Full buyer/provider journey | NOT RUN | Complete provider registration and buyer purchase through installed Freighter, then receipt. Message-sign prompt awaits user. |
| U04 | Mobile and accessibility | PASS | [25-route 360px axe and keyboard audit](evidence/ui/accessibility.json): no automated WCAG A/AA violations or overflow; skip link, closed drawer focus order, focus wrap and Escape return passed. Existing 768–1920px route tests also passed. Manual screen-reader review remains a separate polish task. |
| U05 | Reload mid-job and reconnect | NOT RUN | Reload at funded and pending stages; reconnect wallet and verify persisted hash/state without resubmission. |
| U06 | Verified proof receipt | PASS | [Live proof receipt](https://blind-signal.vercel.app/receipts/10) and [browser independent verification](evidence/ui/interactions.json). |
| D01 | SDK CLI purchase/receipt verification | PASS | [SDK-funded job #8](evidence/sdk-worker-smoke.json) and [hosted provider job #9](evidence/hosted-provider-smoke.json). |
| D02 | MCP discovery/read/mutation | PASS | [Stdio discovery/read/replay](evidence/mcp-stdio.json) and [fresh MCP job #11](evidence/mcp-live-smoke.json): real agent purchase, hosted proof settlement, on-chain USDC, browser proof verification, changed-intent rejection and no duplicate on repeated run ID. |
| O01 | Fresh clone and documented start | PASS | [Public clean-clone test](evidence/clean-clone.json): frozen install, pinned artifact restore/verification, fresh DB migration/seed/index of 37 real Testnet events, TypeScript, 38 proof checks, 6 contract tests, production web build, local demo/receipt browser routes. Host Rust toolchain workaround documented. |
| O02 | Deploy and manifest | PASS | [Public release evidence](evidence/public-release.json): exact Testnet asset/contracts verified at ledger 6273064, all six artifact hashes checked, 26-commit Gitleaks scan clear, public repository and source/evidence links HTTP 200. |
| O03 | Security scan and final test run | NOT RUN | Run secret/dependency/license scan and full CI matrix; document all P0/P1 findings. |

## Manual wallet checkpoint

The live frontend connected the dedicated buyer Testnet address in Chrome and opened a real Freighter-compatible message-sign request. The browser automation security policy forbids control of extension pages. User approval of that popup is required before recording browser message signing, trustline signing, or purchase signing as `PASS`. No seed phrase or private key should be entered into BlindSignal.

## Gate summary

The full BUILD.md gate remains open. In particular, manual browser signing, remaining negative contract cases, indexer failure modes, complete UI interaction coverage, clean-clone reproducibility, full CI/security review and hackathon submission are not yet proven. The repository and live site are public.
