# Three-minute Testnet demonstration runbook

The [105.92-second public verification walkthrough](evidence/media/public-verification-2026-12-17.webm) was recorded from the live app on 2026-12-17. It shows historical confirmed job #39, its public proof reverified by a read-only RPC simulation, historical refund #36, agent policy, and the explorer. It is unauthenticated and contains no new wallet signature or transaction. Its [recording evidence](evidence/public-walkthrough-2026-12-17.json) includes the exact scope and file hash.

The table below is the remaining three-minute wallet-signed recording plan. Use [the live app](https://blind-signal.vercel.app/) and a funded Stellar Testnet wallet. Record actual pending time or label edited time compression. Test assets have no monetary value. The provider's demo records are synthetic and self-attested.

| Time | Screen and action | Exact claim to show |
| --- | --- | --- |
| 0:00–0:20 | [Home](https://blind-signal.vercel.app/) and [marketplace](https://blind-signal.vercel.app/marketplace) | Buyers purchase bounded answers; the 16 source values, salt and exact total stay with the provider. Answers and payments are public. |
| 0:20–0:40 | Inventory service, 500-unit tier and snapshot/provenance | Quote fixes price, scope, threshold, commitment, provider and expiry. YES and NO are both billable if proven. |
| 0:40–1:05 | [Onboarding](https://blind-signal.vercel.app/onboarding) then wallet-approved purchase | Show the actual Freighter Testnet network, official USDC trustline/balance, signature prompt, transaction hash and job ID. Do not show any seed phrase or private key. |
| 1:05–1:35 | Funded job timeline and provider worker; then [public receipt](https://blind-signal.vercel.app/receipts/10) | Proving occurs locally; only an on-chain valid Groth16 proof releases official Testnet USDC. Show actual RPC confirmation before saying settled. |
| 1:35–1:55 | Invalid proof demonstration from the [core smoke evidence](evidence/smoke-b6e6d34d22.json) | Label the invalid-proof result **simulation rejected**, show unchanged escrow/provider balances, then show the separate valid settlement transaction. |
| 1:55–2:15 | [Timeout service](https://blind-signal.vercel.app/marketplace) and [job #5 refund evidence](evidence/smoke-b6e6d34d22-refund.json) | Expiry enables a full refund to the original funding source. The historical refund is a confirmed Testnet transaction. |
| 2:15–2:40 | [Agent vault](https://blind-signal.vercel.app/agents) and [agent run evidence](evidence/agent-autonomy-smoke.json) | On-chain allowlist, per-job limit, cumulative gross cap and revocation constrain the agent. Label denied attempts as simulations unless a failed ledger transaction is shown. |
| 2:40–3:00 | [Explorer](https://blind-signal.vercel.app/explorer), [receipt](https://blind-signal.vercel.app/receipts/10), [manifest](../deployments/testnet.json) and [source](https://github.com/zoefunds/Blind-Signal) | Reverify the public proof and exact Testnet identifiers. End with “No valid proof. No payment.” |

Before recording, verify the live [API readiness](https://blind-signal-api.vercel.app/readyz), provider presence, wallet XLM/USDC, and service freshness. If a live job is delayed or the network is degraded, show the pending state honestly and use the dated [historical transaction evidence](EVIDENCE.md) as a separate segment. Do not splice old and new states into one apparent transaction. A real installed-Freighter journey remains an open acceptance check in [ACCEPTANCE.md](ACCEPTANCE.md).
