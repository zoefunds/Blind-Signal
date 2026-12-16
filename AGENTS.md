# Working on BlindSignal

Read BUILD.md entirely before changing the product. PROGRESS.md is the status ledger;
docs/evidence contains public-only actual results, not simulated success fixtures.

## Commands currently implemented

- `pnpm install --frozen-lockfile --ignore-scripts`
- `pnpm zk:build` — compile and check actual public signal ordering.
- `pnpm zk:setup` — NEW test-only ceremony, refuses existing final key.
- `pnpm zk:test` — fresh real proofs and negative witnesses.
- `pnpm artifacts:verify` — fail on any changed pinned artifact.
- `pnpm contracts:build` — Stellar CLI 30.0.1 build (raw cargo WASM build is unsupported by SDK 30).
- `pnpm contracts:test` — native host tests with real proof bundles.
- `pnpm testnet:accounts` — dedicated Testnet account/trustline setup.
- `pnpm testnet:verifier` — actual RPC positive/negative verifier simulations.
- `pnpm spike:testnet` — resumable deployed feasibility spike, real official USDC required.

## Invariants

- Testnet only, exact passphrase and canonical Circle asset. Never substitute assets.
- No private records, salts, witnesses, decrypted snapshots, keys, or private totals in API, logs, Git, telemetry or public evidence.
- All money/proof/policy authority belongs to contracts. Simulation is not ledger confirmation.
- Never retry ambiguous money actions with a new transaction until prior hash/state reconciled.
- No mocks in the live product. Test mocks must be explicitly isolated.
- Preserve immutable job terms, provider-only settlement, correct original refund destination, and monotonic gross agent allocation.
- Keep all money integer atomic units and all public fields canonical, without modulo reduction.
- Commit meaningful tested changes and push to origin as requested. Never force push or overwrite existing user work.
- Frontend and backend hosting: Vercel, per explicit user direction.
- Generated `contracts/verifier/src/vk.rs` comes from `scripts/zk-export-vk.mjs`. A changed ceremony requires a new verifier/deployment.

## Map

`circuits/`: threshold circuit/artifact manifest. `contracts/verifier/`: immutable native BN254 verifier.
`contracts/spike/`: temporary single-job feasibility contract, **not final protocol**.
`packages/zk/`: canonical encoding/commitment. `scripts/`: build/prove/deploy/evidence tools.
`private/`: ignored, local-only encrypted identities and private test snapshots.

The marketplace, API, frontend, provider worker, agent, SDK and MCP are implemented and deployed on Testnet. Their remaining acceptance and security gaps are tracked in `docs/ACCEPTANCE.md`; do not mark the overall BUILD gate complete until those checks pass.
