# BlindSignal progress

## 2026-12-15 — Phase 0 in progress

- Read all 1,081 lines of the supplied specification before writing code; preserved it as BUILD.md.
- Workspace was empty; initialized Git without overwriting existing work.
- Live `getNetwork` returned the exact Testnet passphrase and protocolVersion 30.
- Read official Stellar ZK guidance: Circom/Groth16 BN254 is the selected route. No oracle fallback.
- Installed tool inventory: Node 26.0.0, pnpm 9.15.9, Rust/Cargo 1.95.0. Stellar CLI and Circom initially absent.
- Next: pin tools, compile full threshold circuit, generate fresh proofs, deploy immutable verifier and minimal USDC settlement spike.

## Gates

| Phase | Status | Evidence |
|---|---|---|
| 0: real proof + official USDC settlement | PASS (core feasibility) | Full-circuit proof + actual official USDC payout; docs/evidence/spike-settlement-balances.json |
| 1: core protocol | IN PROGRESS | 23-method contract compiles; host tests under development |
| 2: provider/prover | NOT RUN | |
| 3: API/indexer/agent/SDK/MCP | NOT RUN | |
| 4: full UX | NOT RUN | |
| 5: hardening/public deployment | NOT RUN | |
| 6: submission | NOT RUN | |

No public app, audit, final protocol deployment, or submission is claimed.

### Phase 0 checkpoint

- User selected https://github.com/zoefunds/Blind-Signal.git and Vercel for frontend/backend. Two incremental commits pushed. GitHub and Vercel CLI authenticated.
- Full circuit compiled: 6,137 nonlinear + 8,023 linear constraints; 8 public signals checked against compiler symbols.
- Single-operator test-only Phase 1/2 ceremony verified; public artifact hashes in circuits/artifacts.manifest.json. No production setup claim.
- 38 real circuit/proof checks passed; seven fresh proofs cover both templates, YES/NO/equality, zero and maximal values. Public-only bundles and timings in docs/evidence.
- Derived official USDC SAC CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA; RPC verified metadata and decimals=7.
- Five dedicated encrypted local testnet identities funded through Friendbot; real USDC trustline transactions recorded. Circle faucet UI accepted buyer request; balance receipt still pending.
- SDK 30 requires Stellar CLI build orchestration: raw cargo WASM build failed correctly; `stellar contract build` passed with CLI 30.0.1.
- First verifier upload submitted; JS SDK 17 returns Uint8Array hashes, so initial polling hash serialization failed. Corrected with Buffer conversion and reconcile original submission before any retry.
- Settlement and live verifier acceptance remain NOT RUN. Full protocol/UI remain pending Phase 0 gate.

### Phase 0 gate passed — subsequent evidence

- Verifier CBNSMGBNVMLPLQO2Q5BNK6FJHIGD4W27QK7PUAN355MSOOCJ7ZV23NVU deployed and accepted full-circuit proof in tx 4c1bf1beeb4a255423dee9733568de7b189324f118f8880af5a263fb895fe798.
- 20 additional live RPC simulations passed (7 valid; 13 negative). These are explicitly simulations, not confirmed failed ledger transactions.
- Buyer received 20 official testnet USDC. Spike funding tx bcb8da68619d75aebc767bd483a588aa187423ef10dcb74ebc41b06a9844aa7f confirmed at ledger 6268724.
- Fresh job-context-bound proof settled tx 3ebcda0a93386eb978124f84b189c3e03bc11f8a1ca2cf99d1d5a37abadd6cf7 at ledger 6268727. Provider +4,900,000 atomic, treasury +100,000, escrow -5,000,000. Tampered job_tag rejected by verifier; replay rejected; balances reconciled.
- Native verifier test passed using seven real proof vectors plus negative signals/scalars/points.
- Published public pinned artifacts at https://github.com/zoefunds/Blind-Signal/releases/tag/phase0-artifacts-v1 (single-operator TESTNET-only setup).
- Core protocol compiles to ~27 KB with registry/snapshots/quotes/escrow/vaults/refunds. Initial host harness failed because SDK now invokes constructor even in deprecated register_contract; harness is being corrected. These core tests are NOT yet passing.
- Requested frontend URL https://blind-signal.vercel.app/ currently returns DEPLOYMENT_NOT_FOUND; no matching project in available Vercel scope. Will create/link target during frontend deployment.
- User requested buyer secret: provided ONLY in ignored owner-readable local private/buyer-wallet.secret.txt. Explicit Git/Docker/Vercel exclusions protect private files. No secret in public evidence.
- Standalone Rust 1.95.0 toolchain installation hit a download race; existing stable reports identical 1.95.0 and builds work with RUSTUP_TOOLCHAIN=stable. Resolve reproducible toolchain install before clean-clone gate.
