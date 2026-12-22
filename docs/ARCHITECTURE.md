# System architecture and trust boundaries

BlindSignal's deployed instance is fixed to [Stellar Testnet](../deployments/testnet.json). The protocol contract and canonical Circle Testnet USDC SAC own financial state. Vercel services serve the product and public read models; PostgreSQL is an index, not a ledger.

```mermaid
flowchart LR
  B[Buyer browser + Varial] --> W[Next.js on Vercel]
  W --> A[Fastify API on Vercel]
  W --> R[Stellar RPC]
  A --> D[(PostgreSQL public index)]
  A --> R
  I[Indexer] --> R
  I --> D
  P[Provider local worker] --> R
  P --> S[Encrypted private snapshot]
  G[Delegated agent / MCP] --> R
  R --> C[Protocol contract]
  C --> V[Immutable Groth16 verifier]
  C --> U[Official Testnet USDC SAC]
```

The buyer signs a reviewed Soroban transaction with Varial through the legacy `@stellar/freighter-api` transport. Signing and broadcasting are separate user actions. The browser and API can build quotes and display indexed data, but neither can set a job's immutable terms after funding or pay a provider. The contract computes the job context and authorizes state transitions. The provider holds the private values and salt locally, generates a Groth16 proof, then signs settlement with its own Testnet identity. The deployed demo daemon uses limited synthetic snapshots; it is a separate Vercel project from the public API and frontend.

The API provides wallet challenge sessions, metadata, presence, provider telemetry, public lists, receipts and transaction lookup. Authenticated metadata and preferences are in PostgreSQL. The chain indexer stores events, current public objects and public proof bundles under a deployment ID. Indexed lists can lag; `/readyz` reports cursor freshness and coverage. Job, quote, vault and provider detail reads use RPC where specified. A provider heartbeat or proving stage is explicitly `PROVIDER_REPORTED`, never a ledger confirmation. See [API source](../apps/api/src/app.ts), [operations](OPERATIONS.md) and [API reference](API.md).

The deterministic agent uses a dedicated delegated key, not an owner's key. Its local signer checks the exact Testnet contract, `create_agent_job` method, vault, allowed service, threshold, quote and fee cap immediately before signing; the contract independently checks vault allowlist, spend limits, expiry and revocation. MCP exposes read tools without a signer; mutation tools require an explicit local vault/service allowlist and use separately scoped signers for purchase or refund. A stable run ID persists the first submitted hash so an ambiguous result cannot create a second purchase. See [agent runtime](../apps/agent/src/runner.ts), [signer guard](../packages/sdk/src/constrained-agent-signer.ts), [MCP server](../apps/mcp/src/server.ts) and [SDK](../packages/sdk/src/index.ts).

No private values, salt, witness, decrypted snapshot or key belongs in the API, read database, Git or public evidence. Public thresholds and repeated YES/NO results can leak information about the underlying total; provider provenance remains self-attested. The single-operator Testnet ceremony and remaining manual acceptance limits are described in [LIMITATIONS.md](LIMITATIONS.md) and [ACCEPTANCE.md](ACCEPTANCE.md).
