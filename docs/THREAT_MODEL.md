# Threat model

The protected assets are provider values/salts and signing keys, buyer escrow and vault balances, and the integrity of public proof receipts. The public Testnet ledger deliberately exposes job terms, thresholds, answers, proof signals, addresses and transfers. [SECURITY.md](SECURITY.md) records controls and incident actions; [PROTOCOL.md](PROTOCOL.md) records the exact chain invariants.

| Attacker action | Boundary and control | Residual risk |
| --- | --- | --- |
| Forge a threshold answer or swap snapshot | Circuit commitment, pinned VK, contract signal binding and provider authorization | Single-operator setup and verifier are unaudited; provider can self-attest false source records |
| Replay proof or redirect payout | Unique XDR-derived job context, immutable recipient/asset, one terminal transition | A provider may prove a fresh valid job over the same snapshot; repeated queries reveal information |
| Spend beyond agent mandate | Separate delegated key; contract allowlist, per-job and lifetime gross caps, expiry and revoke | A stolen agent key can consume the remaining authorized budget until revoke/expiry, plus its XLM fee balance |
| Misstate progress or receipt through API/index | Chain detail and transaction status are authoritative; index source/ledger and provider-reported stages are labelled. An agent run can report completion only when its confirmed agent-source transaction, immutable job terms, objective and public trace agree | Indexed history may lag or have an RPC retention gap; intermediate provider/agent telemetry may be missing or dishonest |
| Duplicate a money action after timeout | Browser, SDK, worker and agent persist the original signed hash and reconcile it | RPC outage may leave an obligation unresolved for an extended period |
| Exfiltrate a private witness | Provider-local computation, ignored private paths, restricted hosted synthetic worker, redacted API logs, CSP and sentinel scans | Hosted provider log egress and low-entropy slot leakage are not fully accepted |
| Cross-network or wrong-asset payment | Exact Testnet passphrase, fixed Circle asset SAC and deployment ID checks | Circle issuer actions and Testnet resets remain external availability risks |

The adversary can control public metadata, a buyer wallet, an agent key within its vault policy, an RPC response or the read database, depending on the scenario. None of those alone should be able to settle without a provider-authorized valid proof or move a refund to a new destination. A compromised provider key can settle only its bound jobs with proofs for published commitments; it can also withhold work until refund. Contract and issuer behavior, not API labels, determine final funds. See [actual negative and settlement evidence](EVIDENCE.md) and [open acceptance cases](ACCEPTANCE.md).
