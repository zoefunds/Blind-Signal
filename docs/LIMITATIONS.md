# Current limitations

BlindSignal is a hackathon application on **Stellar Testnet only**. Test assets have no monetary value. Its single-operator Groth16 setup and contracts have not received an independent audit and must not be treated as mainnet financial infrastructure.

- A proof verifies the fixed threshold computation against a committed 16-slot snapshot. It does not establish that the provider's source data is authentic, complete, current before registration or independently attested. Hosted demo data is synthetic and self-attested.
- Thresholds, YES/NO answers, proof bytes, job terms, addresses, times and Testnet USDC transfers are public. Repeated queries can narrow an underlying total. Fixed tiers reduce but do not eliminate this inference risk.
- Circle controls the official Testnet USDC issuer and faucet. Availability, trustline policy, freeze/clawback controls and Testnet resets are external. Friendbot supplies XLM, not USDC.
- The browser computes and stores a provider snapshot commitment locally; actual Groth16 proving and settlement use the separate local provider worker or the limited synthetic demo daemon. The browser does not claim to generate a full Groth16 proof today.
- A provider heartbeat and optional job telemetry are off-chain reports. Only a confirmed contract transaction establishes proof verification, payment or refund. A provider may be online yet miss a job deadline.
- The PostgreSQL index is a replaceable read model. It can lag or lose historical event coverage beyond RPC retention; `/readyz` and `coverageGap` report that condition. RPC/TTL archive failures require operator reconciliation.
- Installed-Freighter signing, trustline, insufficient-funds, reload and full buyer/provider journeys remain open manual acceptance cases. Isolated browser harness tests do not replace extension evidence. Privacy sentinel checks found no high-entropy secret matches in sampled public surfaces and available API logs, but hosted provider log egress and low-entropy individual slot leakage are not fully verified. See [ACCEPTANCE.md](ACCEPTANCE.md).
- GitHub Actions cannot start a runner due to an unresolved account billing lock. Local release checks and Vercel builds passed, but hosted CI has no executed steps. The official Full Orbit category/rules/deadline are still unverified because the organizer pages returned a CAPTCHA/WAF response here. No video or DoraHacks submission is claimed.

Current confirmed transactions, measured tests and exact deployment IDs are in [EVIDENCE.md](EVIDENCE.md). The [submission draft](SUBMISSION.md) lists the remaining publication steps.
