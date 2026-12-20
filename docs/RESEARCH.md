# Research ledger

Research date: 2026-12-15 (user timezone Africa/Lagos).

## Read sources

- https://github.com/stellar/stellar-dev-skill/blob/main/skills/zk-proofs/SKILL.md — BN254 native pairing available from protocol 25; use Groth16 for witness privacy. Non-ZK UltraHonk reference is unsuitable.
- https://raw.githubusercontent.com/stellar/stellar-dev-skill/main/skills/smart-contracts/development.md — auth trees, atomic rollback, constructor, persistent storage and TTL.
- https://developers.circle.com/stablecoins/usdc-contract-addresses — official asset listing; testnet issuer validation pending.
- https://api.github.com/repos/stellar/stellar-cli/releases/latest — observed release v30.0.1; pin exact binary, not runtime latest.

The attempted URL https://developers.stellar.org/docs/build/smart-contracts/advanced-topics/cryptography/zk-proofs was inaccessible through the web tool. Official skill points to `/docs/build/apps/zk` instead.

## Live observation

POST https://soroban-testnet.stellar.org `getNetwork` returned:
```json
{"friendbotUrl":"https://friendbot.stellar.org/","passphrase":"Test SDF Network ; September 2015","protocolVersion":30}
```

Protocol capability alone does not prove application feasibility. Actual proof verification, native encoding, resource measurement and official USDC settlement remain required.

## Historical provisional pins

Stellar CLI 30.0.1, JS SDK 17.5.0, snarkjs 0.8.0, circom2 npm wrapper 0.2.23, circomlib 2.0.5, circomlibjs 0.1.7. Compatibility must be demonstrated before finalizing Phase 0.

## Verified implementation — 2026-12-16

- [Circle's current USDC address table](https://developers.circle.com/stablecoins/usdc-contract-addresses) lists Stellar Testnet `USDC-GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`; this is distinct from its mainnet Stellar issuer. The [deployed manifest](../deployments/testnet.json) uses the Testnet issuer, derives SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`, and records seven decimals. [Account and asset evidence](evidence/accounts.json) and the [live deployment recheck](evidence/deployment-recheck-2026-12-16.json) confirm the asset and SAC. The earlier “issuer validation pending” note above is superseded.
- [Stellar's ZK documentation](https://developers.stellar.org/docs/build/apps/zk) identifies BN254 host functions introduced at protocol 25. `pnpm verify:deployment` confirmed the exact Testnet passphrase, current protocol deployment config, fixed verifier and USDC SAC at ledger 6283281. [Actual proof-conditioned settlements and refunds](EVIDENCE.md) supersede the earlier feasibility-pending note above.
- The package lock and `rust-toolchain.toml` pin the working application toolchain. [The local release gate](evidence/local-gate-2026-12-16.json) passed six artifact hashes, 38 circuit checks and eight native tests. A new trusted setup would produce new proof artifacts and require a new verifier/deployment; the current ceremony is single-operator Testnet-only.

The organizer category/rules/deadline were unverified at this checkpoint. See the direct browser verification below. No submission claim is made.

## Organizer page access retry — 2026-12-16

The official [Detail](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail), [Rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules) and [Ideas](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/ideas) pages were inaccessible through the web reader. A direct HEAD request to the Detail page returned HTTP 405 with `x-amzn-waf-action: captcha`. Generic DoraHacks dashboard demonstration pages found by search were not treated as Full Orbit rules. This access issue was resolved with a direct browser read on December 17, below.

## Official Full Orbit pages verified — 2026-12-17

Read the actual organizer [Detail](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail), [Official Rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules) (last updated December 9, 2026), [Ideas](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/ideas), and [Builds](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/build) pages in the browser. The site rendered the deadline as **December 29, 2026 at 21:00 UTC+1**, equivalent to **20:00 UTC**; the Rules say the DoraHacks countdown is the official clock. Submissions opened December 14 at 16:00 UTC. The event has **no required theme or tech category**. The Ideas page labels its Mild/Medium/Spicy/Wild ideas as prompts, not submission categories.

To be eligible, the Details and Rules require a public GitHub/GitLab/Bitbucket repository with full source and a clear README, a working Stellar Testnet or Mainnet deployment with contract IDs or transaction hashes, and clear setup/run instructions or a live link. A demo video is optional. Judges clone, build and run the repository; only work done during the submission period is scored. The rubric is Working product 30, Innovation 25, Market fit 25, Code quality 20. Unverifiable claims count as not done. First place is stated as $3,000 worth of XLM, part of a $10,000 top-ten pool; no outcome or eligibility is inferred for BlindSignal.

The official Rules list participant age, location/sanctions, employment and other eligibility conditions and require prize payee identity, Stellar address and tax verification if selected. The owner must review eligibility and supply any later private verification directly to the organizer; none belongs in this repository. Submitting also agrees to organizer terms. No entry was submitted or account/identity details accessed during this read.

The [Builds page](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/build) displayed “Private Builds list — Submissions are set private by the hackathon organizer.” It showed a 298-build tab count at observation, but no project cards were public to review. There is therefore no supported claim about current competitors or rank. The Ideas page calls out agent registries/marketplaces, ZK KYC, proof-of-reserves and generic x402 paywalls as common themes. BlindSignal's demonstrated distinction is the combination of a job-bound private threshold proof, native on-chain verifier, atomic official Testnet USDC escrow, and on-chain constrained buyer agent; the submitted product still needs to prove the full wallet journey.

## Onboarding reserve and faucet recheck — 2026-12-17

- [Circle's public faucet](https://faucet.circle.com/) was reachable and its indexed network selector listed **Stellar Testnet**. Its FAQ says no account is required for the public faucet, USDC requests are currently limited to 20 per address and blockchain every two hours, and limits/availability are controlled by Circle. The app links to that official domain, asks for the public address only, and treats a submitted faucet request as unconfirmed until the Testnet balance changes. No Circle faucet request was submitted during this recheck.
- [Stellar's current XLM guide](https://developers.stellar.org/docs/learn/fundamentals/lumens) and [sponsored-reserves guide](https://developers.stellar.org/docs/build/guides/transactions/sponsored-reserves) state the account minimum is `(2 + subentries + sponsoring - sponsored) × baseReserve`, while XLM selling liabilities reduce spendable balance separately. The new trustline preflight reads the actual Horizon account and latest ledger base reserve, then requires one additional reserve plus the transaction's configured 1,000-stroop fee budget before wallet signing. This is a fresh estimate; the network remains the final authority.
- The dedicated Testnet reserve-check account received XLM from Friendbot in [transaction `700445bd…aa976`](https://stellar.expert/explorer/testnet/tx/700445bd95ade6df45116e0fc645f612ef97ba44c13ebdfa8583c02a5e2aa976). Horizon ledger 6299890 reported a 5,000,000-stroop base reserve; the deployed API returned matching integer arithmetic. A separate browser flow created the official Circle trustline in [transaction `c5f6824b…33064`](https://stellar.expert/explorer/testnet/tx/c5f6824b393892f077a43214e5cf83eaeb71c20de7978fa611feb54720833064), confirmed in ledger 6299864. The signer was an isolated local test identity, not an installed wallet approval.

## Wallet rebrand recheck — 2026-12-17

[Stellar Development Foundation announced that Freighter became Varial](https://stellar.org/blog/foundation-news/freighter-is-now-varial) and explicitly tells existing Freighter integrations to update branding. [Varial's connection documentation](https://github.com/stellar/freighter-developer-docs/blob/main/extension/connecting.md) says the injected `window.stellar.provider` remains `"freighter"` for compatibility and documents the newer `@stellar/varial-sdk`; it also says the older `@stellar/freighter-api` package lacks the extension allow-list `disconnect()` method. BlindSignal's existing legacy transport successfully performed an actual installed Varial message-sign authentication and later a user-approved job #51 buyer purchase. The app's Disconnect clears the BlindSignal session and local state but does not claim to revoke the wallet extension's allow-list permission. Installed provider approval and reconnect acceptance remain open.

## Official Testnet USDC guidance recheck — 2026-12-20

- [Circle's current USDC address table](https://developers.circle.com/stablecoins/usdc-contract-addresses) still lists Stellar Testnet `USDC-GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`, matching the pinned deployment. [Stellar's current Testnet wallet guide](https://developers.stellar.org/docs/build/agentic-payments/x402/quickstart-guide) instructs users to establish that issuer's trustline before requesting USDC from Circle's faucet.
- [Circle's public faucet](https://faucet.circle.com/) currently lists Stellar Testnet and a 20-USDC request. Its page says a request per asset/network pairing every two hours, while its FAQ describes a 20-USDC limit per address/blockchain every two hours. Because those descriptions differ, the product does not promise a numeric allowance or delivery time. It links to Circle, shows the live official-asset balance, and says a faucet confirmation is not an on-chain transfer. This was a read-only page check; no faucet delivery or installed Varial trustline approval was verified. N04 remains open.
