# Third-party notices

- snarkjs 0.8.0 — 0KIMS association, GPL-3.0-or-later. Linked locally for actual Groth16 proving and verification. Root LICENSE includes GPL v3.
- circomlib 2.0.5 — iden3, LGPL-3.0; unmodified Poseidon, bit decomposition and comparison circuits imported from pinned package.
- circomlibjs 0.1.7 — iden3, GPL-3.0; matching local Poseidon implementation.
- circom2 0.2.23 — npm WASM wrapper around Circom; exact package/license retained in node_modules; compiler reports 2.2.3.
- @stellar/stellar-sdk 17.5.0 — Stellar Development Foundation, Apache-2.0.
- soroban-sdk 30.0.0 and Stellar CLI 30.0.1 — Stellar Development Foundation, Apache-2.0.
- Native verifier adapted from https://github.com/NethermindEth/stellar-private-payments/tree/95f1e4590b3ef0bec5d836d2f51d2b47b42e290e/contracts/circom-groth16-verifier — Apache-2.0, upstream LICENSE copyright 2025 Stellar Development Foundation. Retained at contracts/verifier/LICENSE. Modified for this circuit, canonical scalar validation, infinity rejection, and fixed ABI. No audit claim.

Dependency-wide license audit remains pending; these notices cover currently reviewed direct primitives.
