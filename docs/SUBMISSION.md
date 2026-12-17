# Full Orbit submission handoff

**Status:** Prepared draft; **not submitted**. The official [Detail](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail), [Rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules) and [Ideas](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/ideas) pages could not be read here on 2026-12-16 because the site returned a CAPTCHA/WAF response. Category, eligibility, required form fields and final deadline must be checked in the organizer's own interface before submission. No prize or category claim is made from an inaccessible page.

## Project copy

**BlindSignal — Buy Answers. Not Data.** A buyer or constrained agent purchases a fixed inventory or revenue threshold answer over a provider's committed, private 16-slot dataset. The provider generates a Groth16 proof locally. An immutable Stellar Testnet verifier checks it, and the Soroban protocol releases official Circle Testnet USDC only when the proof satisfies the job's fixed terms. Invalid proofs cannot trigger payout, and an expired job can be refunded to its original funding source. YES and NO are both valid paid outcomes. The demo data is synthetic and self-attested; a proof verifies computation against a commitment, not real-world data provenance.

## Links to paste into the organizer form

- Source: [github.com/zoefunds/Blind-Signal](https://github.com/zoefunds/Blind-Signal)
- Live app: [blind-signal.vercel.app](https://blind-signal.vercel.app/)
- Public API: [blind-signal-api.vercel.app/v1/config](https://blind-signal-api.vercel.app/v1/config)
- Contract and verifier: [deployment manifest](../deployments/testnet.json)
- Actual Testnet money/proof evidence: [evidence ledger](EVIDENCE.md)
- Public historical verification walkthrough: [WebM video](evidence/media/public-verification-2026-12-17.webm) and [capture evidence](evidence/public-walkthrough-2026-12-17.json). This does not show a new wallet signature or settlement.
- Demo recording plan: [DEMO.md](DEMO.md)
- Security and limitations: [SECURITY.md](SECURITY.md), [LIMITATIONS.md](LIMITATIONS.md), [acceptance matrix](ACCEPTANCE.md), [PROGRESS.md](../PROGRESS.md)

## Before submitting

1. Open the organizer's actual form and verify category, rules, eligibility, deadline, media requirements and submission fields. Record the confirmed page links and date in [RESEARCH.md](RESEARCH.md). The current source text treats “Spicy and Wild” as provisional.
2. Complete the remaining installed-Freighter wallet acceptance journeys in [ACCEPTANCE.md](ACCEPTANCE.md), or disclose each precise gap in the submission. The sampled [provider/API privacy log check](evidence/privacy-sentinel.json) passed for its observed retention window. The local release gate passed; GitHub-hosted CI is unavailable because of the documented billing lock.
3. Record and review the full wallet-signed demo from [DEMO.md](DEMO.md). The existing public walkthrough documents historical Testnet results, but it does not satisfy this live wallet journey. Add the full demo's public link only after verifying it.
4. Check every public link in an unauthenticated browser, confirm Testnet transactions still resolve after any reset, and replace outdated screenshots or hashes if deployment changes.
5. Submit from the authorized organizer account. Save the actual submission confirmation and timestamp here without private account data. No submission confirmation exists yet.
