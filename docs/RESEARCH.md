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

## Provisional pins

Stellar CLI 30.0.1, JS SDK 17.5.0, snarkjs 0.8.0, circom2 npm wrapper 0.2.23, circomlib 2.0.5, circomlibjs 0.1.7. Compatibility must be demonstrated before finalizing Phase 0.

Organizer category/rules/deadline remain unverified. No prize or submission claim.
