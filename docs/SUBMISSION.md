# Full Orbit submission handoff

**Status:** Prepared draft; **not submitted**. The organizer's [Details](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail), [Rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules) and [Ideas](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/ideas) were read directly on December 17, 2026. Full Orbit has no required category. The deadline shown was December 29, 2026 at 20:00 UTC; DoraHacks' live countdown is authoritative. See [RESEARCH.md](RESEARCH.md) for the recorded requirements. The owner must personally review eligibility and any later account or prize verification.

## Project copy

**BlindSignal — Buy Answers. Not Data.** A buyer or constrained agent purchases a fixed inventory or revenue threshold answer over a provider's committed, private 16-slot dataset. The provider generates a Groth16 proof locally. An immutable Stellar Testnet verifier checks it, and the Soroban protocol releases official Circle Testnet USDC only when the proof satisfies the job's fixed terms. Invalid proofs cannot trigger payout, and an expired job can be refunded to its original funding source. YES and NO are both valid paid outcomes. The demo data is synthetic and self-attested; a proof verifies computation against a commitment, not real-world data provenance.

## Links to paste into the organizer form

- Source: [github.com/zoefunds/Blind-Signal](https://github.com/zoefunds/Blind-Signal)
- Live app: [blind-signal.vercel.app](https://blind-signal.vercel.app/)
- Public API: [blind-signal-api.vercel.app/v1/config](https://blind-signal-api.vercel.app/v1/config)
- Contract and verifier: [deployment manifest](../deployments/testnet.json)
- Actual Testnet money/proof evidence: [evidence ledger](EVIDENCE.md)
- Current live app screenshots: [desktop](evidence/ui/judge-home-1440.png), [mobile](evidence/ui/judge-home-390.png) and [capture checks](evidence/ui/judge-screenshots-2026-12-18.json)
- New live Testnet journey: [watch on the live demo page](https://blind-signal.vercel.app/demo), [2:56 WebM](evidence/media/live-testnet-journey-2026-12-18-c.webm), [poster](evidence/media/live-testnet-journey-2026-12-18-c-poster.png) and [independently rechecked transaction/video evidence](evidence/live-testnet-demo-2026-12-18-c.json). Job #57 used a dedicated local SDK signer, with confirmed funding and proof-conditioned official test USDC settlement. The continuous original capture was uniformly sped up by 1.16× with no scene cuts; historical negative simulation, refund and agent scenes are separately labeled. This is not installed-wallet approval.
- Installed wallet buyer evidence: [Varial-approved job #51 funding, provider proof settlement and independent receipt](evidence/ui/installed-varial-purchase-job-51-2026-12-17.json). The [mobile receipt screenshot](evidence/ui/installed-varial-job-51-receipt-390.png) shows the confirmed public result; provider-side installed-wallet approval and remaining manual wallet negative cases are still open.
- Browser-controlled autonomous agent evidence: [funded run #50cd…df7c](evidence/agent-browser-funded-ui-2026-12-17.json) used a valid isolated owner message signer in the hosted vault page, a dedicated local agent signer, and the hosted provider. [Job #53's independent observer](evidence/agent-browser-funded-2026-12-17.json) verified the real proof and official Testnet USDC split in ledgers 6303871 and 6303874; the [mobile run card](evidence/ui/agent-run-53-390-2026-12-17.png) shows the complete trace. This is a browser-queued agent purchase, not an installed Varial transaction approval.
- Wallet safety disclosure: [job #52's prompt discrepancy and confirmed settlement](evidence/ui/installed-varial-prompt-disappearance-job-52-2026-12-17.json). The user says the prompt disappeared without approval; the signature mechanism is unknown. Installed-wallet transaction tests are paused. The [deployed two-click signing gate](evidence/ui/signed-submit-gate-2026-12-17.json) passed isolated no-broadcast tests, including a wallet network switch after signing.
- Public historical verification walkthrough: [WebM video](evidence/media/public-verification-2026-12-17.webm) and [capture evidence](evidence/public-walkthrough-2026-12-17.json). This does not show a new wallet signature or settlement.
- Demo recording and judge walkthrough: [DEMO.md](DEMO.md)
- Security and limitations: [SECURITY.md](SECURITY.md), [LIMITATIONS.md](LIMITATIONS.md), [acceptance matrix](ACCEPTANCE.md), [PROGRESS.md](../PROGRESS.md)
- Current local and hosted release gate: [commit `ac9e021` proof, contract, build, deployment, live UI and accessibility checks](evidence/release-gate-2026-12-18-ac9e021.json). GitHub-hosted CI remains blocked by the owner billing lock.
- Minimum-rule check: [public repo, live deployment, run instructions and open gates](evidence/submission-rules-check-2026-12-17.json)

## Before submitting

1. Check the live DoraHacks countdown and submission form fields when ready to submit. The official rules, open theme, minimum repository/deployment/run requirements and optional video status were verified on December 17; the account-specific form and owner eligibility have not been completed. The owner's final submission action agrees to the organizer's rules.
2. Investigate the job #52 signing discrepancy before resuming installed-wallet transaction tests. Complete the remaining installed-Varial journeys in [ACCEPTANCE.md](ACCEPTANCE.md) only after that issue is understood, or disclose each precise gap in the submission. The [expanded privacy check](evidence/privacy-sentinel.json) found zero private matches through job #54 in sampled public surfaces, database rows and fresh provider proof-path logs. The local release gate passed; GitHub-hosted CI is unavailable because of the documented billing lock.
3. Review the locally signed live Testnet video and its exact scope in [DEMO.md](DEMO.md). The separate installed Varial buyer purchase is recorded above; a full wallet-signed demo video and provider-side installed approval are still open. The local SDK signer video does not depict the Varial approval. Use the read-only judge walkthrough while financial wallet testing is paused.
4. Check every public link in an unauthenticated browser, confirm Testnet transactions still resolve after any reset, and replace outdated screenshots or hashes if deployment changes.
5. Submit from the authorized organizer account. Save the actual submission confirmation and timestamp here without private account data. No submission confirmation exists yet.
