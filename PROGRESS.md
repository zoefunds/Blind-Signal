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
| 0: real proof + official USDC settlement | IN PROGRESS | Network identity checked; settlement NOT RUN |
| 1: core protocol | NOT RUN | |
| 2: provider/prover | NOT RUN | |
| 3: API/indexer/agent/SDK/MCP | NOT RUN | |
| 4: full UX | NOT RUN | |
| 5: hardening/public deployment | NOT RUN | |
| 6: submission | NOT RUN | |

No deployed contract, settlement, public app, audit, or submission is claimed.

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
