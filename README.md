# BlindSignal — Buy Answers. Not Data.

BlindSignal is being built as a marketplace for proof-bound answers from committed private datasets. The intended settlement path verifies a real Groth16 proof on Stellar Testnet before releasing official testnet USDC.

**Development status: Phase 0 feasibility. Not yet a complete app or submission.**
Test assets have no monetary value. No mainnet support. No audit or production-readiness claim.

## Verified so far

- Full 16-slot threshold circuit: 38 real local checks, including fresh inventory/revenue YES/NO proofs and negative witnesses.
- Native Soroban verifier tests with actual proof bundles and malformed-input rejection.
- [Confirmed full-circuit proof verification on Stellar Testnet](https://stellar.expert/explorer/testnet/tx/4c1bf1beeb4a255423dee9733568de7b189324f118f8880af5a263fb895fe798).
- Immutable verifier: `CBNSMGBNVMLPLQO2Q5BNK6FJHIGD4W27QK7PUAN355MSOOCJ7ZV23NVU`.
- Official USDC SAC derived and metadata verified: `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`.

See [PROGRESS.md](PROGRESS.md), [public evidence](docs/evidence), and [cryptographic decision](docs/adr/0001-native-groth16.md). The USDC settlement gate remains open pending buyer funding. Frontend/API will be deployed to Vercel; no live app URL yet.

## Development

Current tested environment: macOS ARM64 Apple M1, Node 26.0.0, pnpm 9.15.9, Rust 1.95.0, Stellar CLI 30.0.1. Node LTS validation remains pending (the existing Node 22 installation on the build host has a broken shared-library dependency).

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm zk:build
# For a NEW test-only setup (changes VK and deployment):
pnpm zk:setup
pnpm zk:test
pnpm zk:export-vk
pnpm contracts:build
pnpm contracts:test
```

The build currently expects Stellar CLI 30.0.1 in `.tools/stellar`; install the official binary there. Existing deployment artifacts must match `circuits/artifacts.manifest.json`; regenerating a ceremony will NOT reproduce its hashes. Pinned artifact distribution is being prepared.

`pnpm testnet:accounts` creates five dedicated ephemeral Testnet identities, stores them AES-GCM encrypted under ignored `private/`, funds XLM through Friendbot and establishes USDC trustlines. The wrapping key is filesystem-protected in the same local directory: a compromised host can decrypt it. Never use these identities for mainnet or valuable assets.

`pnpm spike:testnet` requires the local operator identities and snapshot that created the deployed single-job spike; it is not a public marketplace command. No USDC means a clear error, not a substitute token.

## Privacy and limitations

Proofs authenticate calculations against committed records, not the truth or completeness of those records. Demo data is synthetic and provider self-attested. Answers, thresholds, timing, addresses and payments are public. Values and high-entropy salt stay local. Multiple threshold queries can narrow a private total. A valid NO is payable.

The current ceremony is single-operator and **test-only**. A production ceremony and independent security review would be required for stronger claims. Testnet resets can invalidate historical addresses and links.

Original application code is GPL-3.0-or-later to remain compatible with snarkjs. The adapted verifier retains Apache-2.0 attribution and license; see [third-party notices](THIRD_PARTY_NOTICES.md).
