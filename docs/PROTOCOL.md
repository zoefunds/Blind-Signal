# BlindSignal Testnet protocol v1

This describes the deployed `threshold_sum_v1` circuit and protocol contract. [BUILD.md](../BUILD.md) sets the requirements; the [deployment manifest](../deployments/testnet.json) fixes the current Testnet instance. A new circuit, ceremony or verifier needs a new manifest and deployment.

## Statement and commitment

For one published snapshot, the provider holds exactly 16 unsigned 32-bit values and a fresh nonzero random scalar salt. Template `1` means inventory units; template `2` means revenue in integer USD cents. The provider commits with circomlib Poseidon:

```text
h0 = Poseidon(1, scope_tag, template_id, snapshot_version, salt)
h(i+1) = Poseidon(2, h(i), i, values[i]) for i = 0..15
root = h16
answer = 1 if sum(values) >= threshold, else 0
job_tag = Poseidon(3, job_context, root, threshold, answer)
```

The circuit constrains every value to 32 bits, version to 64 bits, threshold and total to 36 bits, threshold and salt to nonzero, and template to 1 or 2. Equality returns YES. The commitment binds the whole ordered vector; it is not a Merkle root or a provenance attestation. The private values, salt and total are never public signals. See [circuit](../circuits/threshold_sum_v1.circom) and [encoding](../packages/zk/encoding.mjs).

## Canonical public signals

The generated compiler/VK order, asserted by `pnpm zk:build`, is:

| Index | Signal | Meaning |
| ---: | --- | --- |
| 0 | `answer` | 0 or 1 |
| 1 | `job_tag` | Constrained Poseidon binding |
| 2 | `root` | Snapshot commitment |
| 3 | `scope_tag` | Domain-separated scope field tag |
| 4 | `snapshot_version` | u64 |
| 5 | `template_id` | 1 or 2 |
| 6 | `threshold` | Positive 36-bit integer |
| 7 | `job_context` | Contract-computed job binding |

Each signal is an exact 32-byte, big-endian BN254 scalar in `[0, r)`, where `r = 21888242871839275222246405745257275088548364400416034343698204186575808495617`. JSON field values are canonical decimal strings with no leading zeros. Untrusted out-of-field values are rejected, never reduced modulo `r`. The proof is 256 bytes: G1 A (64), G2 B (128, Soroban imaginary then real Fp2 limb order), G1 C (64). See [encoding](../packages/zk/encoding.mjs) and [verifier](../contracts/verifier/src/lib.rs).

The scope descriptor is canonical JSON with template, unit, SKU or period and exactly 16 semantic slot labels. Its SHA-256 domain uses `BlindSignal/scope/v1`; the on-chain scope tag stores a zero byte followed by the first 31 hash bytes. The metadata API checks the declared descriptor hash. A snapshot's public `root`, version, observation time and provenance hash are immutable once published; provenance is provider self-attested for the synthetic demo.

## Job binding and escrow

The contract creates a monotonic job ID and immutable `JobTerms`. It hashes the Soroban XDR encoding of `("BlindSignal/job/v1", network_id, Config, contract_address, JobTerms)` with SHA-256, then forms `job_context` as a zero byte plus the first 31 digest bytes. Providers take this value from `get_job`; callers cannot supply a context at settlement. This binds the network, deployment config, contract, funding source, buyer, provider, snapshot, threshold, amount, fee, expiry and recipients through the exact serialized terms. [Source](../contracts/protocol/src/lib.rs).

`Funded (1)` may become `Settled (2)` before expiry only when the bound provider authorizes `settle_job` and the immutable verifier accepts all eight signals. In the same atomic transaction, the contract records the answer/proof digest, transfers the provider payout and fee, and moves pending accounting. After expiry, anyone may invoke `refund_job`; a direct job returns its full escrow to the original buyer, while a vault job restores the vault's available balance. A terminal job cannot settle or refund again. Failed proof, authorization, expiry or token transfer leaves the funded state unchanged. See [Testnet transaction evidence](EVIDENCE.md).

Vault agent allocation is separate from spendable balance. Each agent job reduces available and increases pending, while `gross_reserved_ever` increases for the vault's lifetime. A refund restores available but does not restore gross allowance. The contract checks allowlist, per-job limit, gross cap, expiry and revocation. All USDC amounts are integer atomic units. At the deployed 2% fee, a 5,000,000 atomic (0.50 USDC) job pays 4,900,000 to the provider and 100,000 to the treasury on settlement; an expired direct job refunds all 5,000,000.

## Trust and evidence

`snarkjs` local verification is a prover-side check. The authority for payout is the on-chain native BN254 verifier invoked by the protocol. An RPC simulation is a preflight, not a confirmed transfer. A receipt is terminal only after a successful Testnet transaction and a terminal contract state. Public proof bytes and signals can be reverified against the pinned VK; they do not prove data authenticity. [Ceremony limitation](LIMITATIONS.md), [acceptance status](ACCEPTANCE.md).
