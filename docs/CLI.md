# BlindSignal command line client

The local CLI uses the pinned [Stellar Testnet deployment](../deployments/testnet.json). Read commands require no wallet. Money commands use only an existing encrypted local identity at `private/NAME.enc.json`; the CLI never accepts or prints a seed phrase or private key. `pnpm testnet:accounts` can create dedicated local Testnet identities and official Circle USDC trustlines. Fund the chosen account with **Testnet** USDC before purchasing.

```sh
pnpm cli help
pnpm cli discover --template inventory --fresh
pnpm cli quote --service 1 --threshold 500
pnpm cli status --job 40
pnpm cli receipt verify --job 40
```

The receipt command fetches the public proof bundle, then checks the authoritative job, exact public signals, on-chain digest, pinned key and deployed native verifier through read-only Testnet RPC. A missing bundle is an error; a chain-only SDK receipt does not claim independent bundle verification.

Purchases and refunds require a stable intent name and `--yes`. The CLI checks the official Circle Testnet USDC trustline and available balance before signing a purchase. It saves the exact signed XDR and hash under ignored `private/cli-intents/` **before** broadcast. The files are mode 0600. A repeated intent checks the original hash and never creates a second job or refund.

```sh
pnpm cli purchase --service 1 --threshold 500 --wallet buyer --intent my-query-001 --yes
pnpm cli purchase --service 1 --threshold 500 --wallet buyer --intent my-query-001

pnpm cli refund --job 41 --wallet buyer --intent my-refund-001 --yes
pnpm cli refund --job 41 --wallet buyer --intent my-refund-001
```

If an original hash is unresolved, inspect it on [Stellar Expert Testnet](https://stellar.expert/explorer/testnet). Only after a `NOT_FOUND` check, `--resubmit-same --yes` attempts the **identical** saved envelope and hash. Expired envelopes are refused. A pending or unknown hash must be reconciled before starting a different money intent. A refund may be submitted by another account paying XLM fees, but the contract returns USDC to its original buyer or vault.

```sh
pnpm cli purchase --service 1 --threshold 500 --wallet buyer --intent my-query-001 --resubmit-same --yes
pnpm cli agent demo --vault 16 --objective inventory --scope-tag <64-character-public-hex-tag> --threshold 1000 --max-price-atomic 5000000 --service-ids 1 --max-steps 3 --max-time-seconds 300 --run-id my-agent-001 --yes
pnpm cli:read-test
```

The agent demo delegates to the deterministic, policy-bound local runner and its separate encrypted agent identity. The public scope tag comes from an approved service's `scope_tag` field. It chooses the cheapest fresh compatible quote within the objective's service set, price, attempts and time limits, then can fund one Testnet job under the vault's on-chain limits. It needs a preconfigured, funded vault and agent XLM. Do not reuse a run ID for a new objective.

`--json` emits JSON for read commands and JSON Lines for money actions (a preview followed by a terminal or pending result). Use `pnpm --silent cli ... --json` when feeding another program. Exit status is `0` for a completed read or confirmed action, `2` for validation/preflight errors, `3` for an unresolved saved transaction, and `4` for a confirmed failed transaction. No CLI success label is based on simulation alone. [Live Testnet CLI evidence](evidence/cli-live-2026-12-17.json) includes two funded jobs, one proof settlement and one full refund.
