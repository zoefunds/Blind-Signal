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

Organizer category/rules/deadline remain unverified. No prize or submission claim.

## Organizer page access retry — 2026-12-16

The official [Detail](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail), [Rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules) and [Ideas](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/ideas) pages were inaccessible through the web reader. A direct HEAD request to the Detail page returned HTTP 405 with `x-amzn-waf-action: captcha`. Generic DoraHacks dashboard demonstration pages found by search were not treated as Full Orbit rules. Category, deadline, eligibility, prize terms and submission form requirements therefore remain unverified; the official interface must be checked by an authorized user/browser before submission.
