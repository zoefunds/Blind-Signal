# Testnet security model and operator actions

BlindSignal is a Stellar Testnet application. Its single-operator Groth16 setup and contracts have not received an independent audit. Test USDC has no monetary value. The proof proves a bounded threshold computation over a registered commitment; it does not prove that the provider's records are authentic or complete.

## Trust boundaries

| Boundary | Authority | Current control | Remaining risk |
|---|---|---|---|
| Buyer and owner wallet | Direct jobs, vault creation/deposit/revoke/withdraw | Varial (formerly Freighter) signs exact Testnet transactions in browser; SDK checks signed transaction hash. The installed wallet funded job #51. API has no user signing key. | Wrong-network/rejection, trustline, vault and reconnect extension cases still need acceptance evidence. |
| Provider | Private values, salt, snapshot, proof and settlement signature | Local encrypted backups; isolated Vercel daemon receives only synthetic provider secrets as runtime environment variables. Core contract requires registered provider auth. | Provider can fabricate or omit source records; hosted environment/key compromise can sign only as that provider. |
| Agent and MCP | One-job decision and job signature | Separate local encrypted key; contract allowlist, per-job cap, lifetime gross cap, expiry and revoke; CLI and MCP run IDs save signed hashes before broadcast and reconcile repeat calls. Post-broadcast RPC timeout was injected on a real accepted Testnet transaction and recovered without rebroadcast. | Local host compromise exposes agent key; stale lock needs inspected recovery. |
| Public API and Postgres | Read model, sessions, metadata and indexing | No platform money signer; one-time signed challenge, HttpOnly cookie, CSRF/origin checks, indexed chain provenance, protected index endpoint. Auth expiry, replay, metadata XSS, rate-limit and outage cases have isolated tests. | API/read model can lag or be compromised; fresh writes use RPC simulation and contract auth. Installed-wallet and full UI acceptance remain open. |
| RPC and Stellar ledger | Final proof verification, escrow and payout | Exact Testnet passphrase, immutable verifier and fixed Circle USDC SAC; chain receipts and balances are independently readable. | RPC availability, issuer freeze/clawback, TTL archive and Testnet reset can interrupt service. |

## Privacy and disclosure

- Proof generation uses 16 private values and a per-snapshot salt. A successful proof, public answer, job terms, addresses, amounts and transaction hashes are intentionally public. Repeated approved thresholds or snapshots can narrow the underlying total. Tier bounds are a release policy, not differential privacy or protection against coordinated queries.
- The hosted provider accepts only the two synthetic demo services and known snapshot versions. It does not receive visitor uploads. The public API stores no raw private records, salt, witness or provider key.
- `private/` is ignored by Git, Docker and Vercel uploads. The dedicated provider project stores its synthetic key and snapshots as sensitive environment variables; the public API and frontend projects do not receive them. The proving archive committed to Git contains circuit artifacts, not private witness or setup toxic waste.
- Browser snapshot processing occurs locally. Imported data and encrypted backups are not uploaded by that component. Frontend HTML now receives a per-request nonce CSP: trusted framework scripts, same-origin workers, and Testnet RPC/Horizon connections are allowed; inline event handlers, objects, framing, and untrusted script origins are blocked. Zod runs without its `Function` JIT probe. A [hosted synthetic input egress check](evidence/ui/provider-private-egress-2026-12-17.json) used a real signed-message API session; its [clean-clone-reproducible counterpart](evidence/ui/provider-private-egress-reproducible-2026-12-17.json) uses an explicitly isolated auth-session fixture and runs with `pnpm ui:privacy-egress` without a private key. Both observed seven browser requests after provider import/export and found no private value, filename or backup passphrase in any URL or body; the downloaded backup decrypted locally to the original values and no transaction signature was requested. This covers observed runs, not a future compromised trusted script or unobserved network channel.

## Transaction safety

- Only contract state is financial authority. The UI, SDK, worker and agent must keep an unresolved transaction hash and reconcile it before a new money action. The hosted provider writes the signed settlement hash to Postgres before broadcast; the local agent writes it to an owner-controlled file before broadcast. A `NOT_FOUND` RPC response remains unresolved.
- The contract pins the verifier, Testnet Circle asset and payout destinations. Direct and agent jobs bind the snapshot version/root and terms at funding. Valid YES and NO proofs both settle; after expiry, refund returns escrow to the original buyer or vault.
- Pending, submitted and provider-reported stages are never labelled on-chain confirmed. Independent receipts include the actual proof digest and transaction links.

## Secret scan and exceptions

`gitleaks git --redact --report-format json --report-path /tmp/blindsignal-gitleaks-final.json --exit-code 1 .` later scanned 172 commits on 2026-12-17 and reported no leaks. Four original `generic-api-key` detections were inspected as public SHA-256 digests of `threshold.zkey` and `verification_key.json` in the deployment/artifact manifests. `.gitleaksignore` suppresses only those exact historical fingerprints, not whole paths or future secrets. See the [current local release gate](evidence/local-release-gate-2026-12-17.json).

`pnpm audit --audit-level high` and `pnpm audit --prod --audit-level moderate` passed after pinning patched `ws@8.23.0` and `semver@7.8.6` transitive versions. The remaining low-severity `elliptic@6.6.1` advisory enters through circomlibjs → ethers 5; the advisory lists no patched version. Its affected ECDSA primitive is not used for BlindSignal's Stellar transaction signing, which uses Ed25519, but the dependency remains in the local proving/commitment toolchain. See [dependency audit evidence](evidence/dependency-audit.json).

This scan is one control, not proof that all secrets are absent. Before the repository was made public, tracked and historical filenames and proving archive entries were inspected; no private wallet, witness or snapshot files appeared. Deployment environment values remain outside Git. Any exposed key must be rotated; deleting it from the current tree does not remove history.

## Incident and recovery actions

1. **Suspected provider key exposure:** stop the provider daemon, preserve public transaction hashes and logs, inspect outstanding funded jobs, rotate the synthetic provider identity where protocol rules permit, and publish a dated incident note. Existing jobs remain bound to the registered provider and may need expiry refunds.
2. **Agent key exposure:** owner revokes the vault on-chain, then withdraws only available balance. Already funded jobs can settle or refund. Create a new vault and agent identity for future work.
3. **Indexer outage:** keep catalog reads labelled with their indexed ledger/time, use direct RPC for fresh job state and writes, restore the protected index loop from its cursor, compare event IDs/totals before treating it as caught up.
4. **Testnet reset or archive:** stop signing; verify network and deployed contract state. On reset, generate a new deployment manifest and rerun setup/smoke rather than presenting old receipts as live. For archive, restore the exact stored entry using supported Stellar tooling, re-read state and balances, then reconcile the original transaction hash before retrying.

The SDK now reports an RPC restore preamble as `STORAGE_RESTORE_REQUIRED` and stops construction of a signing request. Recovery requires an operator to identify the exact archived ledger key, submit and confirm its restoration, re-read the manifest-bound config and obligation, then re-simulate the original action. The application does not automatically submit a restore transaction. If a reset changes the deployment domain, publish a new manifest and deployment ID; do not clear the old index or reuse an old signed intent. If event retention has been lost, the indexer rebuilds current objects from authoritative contract reads, preserves previous event/proof records, and marks `coverageGap` until a verified history source fills it. [The isolated fault test](evidence/reset-archive.json) exercised these fail-closed and retention paths; an actual archived Testnet obligation has not been restored.
5. **Verifier or accounting flaw:** stop new demo purchases, retain evidence, allow safe expiry refunds where possible, disclose the issue and deploy a new immutable verifier/protocol. Never silently reinterpret old proof receipts.

The [acceptance matrix](ACCEPTANCE.md) identifies missing negative, concurrency, browser and recovery tests. Until those pass, this project must not be described as audited or mainnet ready.
