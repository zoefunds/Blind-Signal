# Third-party notices

- snarkjs 0.8.0 — 0KIMS association, package metadata GPL-3.0. Linked locally for actual Groth16 proving and verification. Root LICENSE includes GPL v3.
- circomlib 2.0.5 — iden3, package metadata GPL-3.0; unmodified Poseidon, bit decomposition and comparison circuits imported from pinned package.
- circomlibjs 0.1.7 — iden3, GPL-3.0; matching local Poseidon implementation.
- circom2 0.2.23 — GPL-3.0 npm WASM wrapper around Circom; compiler reports 2.2.3.
- @stellar/stellar-sdk 17.5.0 — Stellar Development Foundation, Apache-2.0.
- soroban-sdk 30.0.0 and Stellar CLI 30.0.1 — Stellar Development Foundation, Apache-2.0.
- Native verifier adapted from https://github.com/NethermindEth/stellar-private-payments/tree/95f1e4590b3ef0bec5d836d2f51d2b47b42e290e/contracts/circom-groth16-verifier — Apache-2.0, upstream LICENSE copyright 2025 Stellar Development Foundation. Retained at contracts/verifier/LICENSE. Modified for this circuit, canonical scalar validation, infinity rejection, and fixed ABI. No audit claim.

- @axe-core/playwright 4.14.1 — MPL-2.0, development-only automated accessibility audit.
- ws 8.23.0, semver 7.8.6 and axios 1.22.0 — patched transitive dependencies pinned via pnpm overrides. Package metadata is MIT, ISC and MIT respectively.

`pnpm licenses list --json` reported 12 license identifiers across the installed dependency tree on 2026-12-16: 0BSD, Apache-2.0, BSD-2-Clause, BSD-3-Clause, BlueOak-1.0.0, CC-BY-4.0, GPL-3.0, ISC, LGPL-3.0-or-later, MIT, MPL-2.0 and Unlicense. The only LGPL entry was an optional platform libvips binary used by Sharp. These notices summarize reviewed primitives; package-level license files remain the authoritative terms.

- OpenAPI Initiative structural schema for OpenAPI 3.1, retrieved December 22, 2026 from https://spec.openapis.org/oas/3.1/schema/2022-10-07 — Apache-2.0; unchanged source stored in `tests/api/fixtures/openapi-3.1-schema.json`, license retained alongside as `OPENAPI-LICENSE`. Test code resolves its single dynamic schema anchor explicitly for Ajv compatibility, then separately compiles every operation schema.
- Ajv 8.20.0 and ajv-formats 3.0.1 — MIT, development-only OpenAPI/JSON Schema validation; these versions were already present transitively and are now pinned direct test dependencies.
