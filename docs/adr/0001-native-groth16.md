# ADR 0001 — Native BN254 Groth16

Use Circom threshold_sum_v1 and snarkjs Groth16 with native Soroban BN254 pairing. RPC protocol 30 supports the required primitives. Compile the circuit-specific VK into immutable WASM, with no constructor-supplied or caller-supplied key and no upgrade method.

Reference: NethermindEth/stellar-private-payments commit 95f1e4590b3ef0bec5d836d2f51d2b47b42e290e, contracts/circom-groth16-verifier/src/lib.rs (Apache-2.0; license retained). This implementation is adapted and is not claimed audited. Native host enforces curve and G2 subgroup validity. Explicitly reject point infinity.

Important SDK finding: Bn254Fr reduces inputs modulo r. Therefore accept BytesN<32> public scalars and compare unsigned big-endian values against r BEFORE conversion. G2 Fp2 serialization is c1||c0. Both require real negative tests.

Phase 0 uses a local CSPRNG-contributed test-only ceremony. Entropy remains in process memory, never command arguments or logs. It is a single operator setup and does not justify production security claims. Public transcript, zkey and artifact hashes are retained. A new setup changes VK and requires a new deployment.

Circuit domain constants: 1 snapshot, 2 row, 3 job, all fixed distinct nonzero fields. Compiler-confirmed public order: answer, job_tag, root, scope_tag, snapshot_version, template_id, threshold, job_context.

Circom --inspect reports CA02 for Num2Bits output bits unused by their parent. These are intentional range-check gadgets: the subcomponent constrains boolean bits and reconstruction. The flags do not mean input values lack constraints. Negative witness tests remain required.
