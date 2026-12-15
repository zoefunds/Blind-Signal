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
