# BlindSignal workspace SDK

`@blindsignal/sdk` is the typed local workspace package at [`packages/sdk`](../packages/sdk). It uses the exact generated protocol ABI and the pinned [Stellar Testnet manifest](../deployments/testnet.json). This source package is consumed through a TypeScript-aware runner such as `tsx` or the Next.js build; it is not an independently published npm tarball. No signer or secret is embedded.

```ts
import { BlindSignalClient } from '@blindsignal/sdk';
import manifest from './deployments/testnet.json' with { type: 'json' };

const client = new BlindSignalClient(manifest);
await client.verifyDeployment();
const services = await client.listServices({ template: 'inventory', fresh: true });
const selected = services[0];
if (!selected) throw new Error('NO_FRESH_INVENTORY_SERVICE');
const service = await client.getService(selected.id);
const quote = await client.quote(service.id, 500n);
```

`fresh: true` checks the latest snapshot against the authoritative ledger clock and the service's maximum age. `listServices` fails explicitly above 100 on-chain services; use the paginated API catalog for larger deployments. Quotes expose integer atomic USDC `price`, `fee` and `payout`, snapshot binding, a validity deadline and estimated job expiry. Only the on-chain contract decides whether a later purchase is valid.

## Signing and recovery

Pass a wallet or constrained local signer implementing `publicKey`, the exact Testnet `networkPassphrase` and `signTransaction(xdr)`. The signer must approve the exact transaction; the SDK checks its hash after signing. `buildDirectJob` performs a read-only contract simulation and returns the prepared transaction and resource fee. It does not fund escrow.

```ts
import { mkdirSync, openSync, writeSync, fsyncSync, closeSync } from 'node:fs';

const buyerClient = new BlindSignalClient(manifest, signer);
const fresh = await buyerClient.quote(1n, 500n);
const { expiresAt, fee, payout, asOfLedger, ...terms } = fresh;
const prepared = await buyerClient.buildDirectJob(terms, signer.publicKey);
// Display terms and prepared.transaction.fee, then obtain explicit approval.
mkdirSync('private/sdk-intents', { recursive: true, mode: 0o700 });
const result = await buyerClient.createDirectJob(terms, async (hash, signedXdr) => {
  const fd = openSync('private/sdk-intents/my-query-001.json', 'wx', 0o600);
  try { writeSync(fd, JSON.stringify({ hash, signedXdr })); fsyncSync(fd); }
  finally { closeSync(fd); }
});
```

The callback is called before broadcast. Persist its hash and signed envelope atomically, then reconcile the original hash if an RPC response is ambiguous. `createDirectJob` and the other `mutate` helpers broadcast after that callback returns. For a two-step browser flow, `signMutation(method, args)` returns `{hash, signedXdr}` after wallet signing and **does not broadcast**. Persist it locally and call `recoverSigned(method, hash, signedXdr, source)` only after a separate user Submit action. `recoverSigned` checks the deployment, signer, method, protocol address and hash. It sends the identical envelope only after `NOT_FOUND`, refuses an expired envelope, and rechecks live service terms before sending a saved direct or agent purchase. Never construct a fresh transaction to retry an unresolved money action. A purchase envelope is bounded by its quote deadline; the SDK also rechecks price, snapshot, scope, template and ledger time after wallet signing.

Provider and vault methods are `registerProvider`, `updateProvider`, `createService`, `updateServicePrice`, `setServiceActive`, `publishSnapshot`, `createVault`, `depositVault`, `revokeVault`, `withdrawVault`, `createAgentJob`, `settleJob`/`settleJobBundle` and `refundJob`. Each mutation accepts an optional signed-envelope persistence callback. The contract enforces owner, provider, agent and refund authority independently of the SDK.

## Public receipt

```ts
const response = await fetch('https://blind-signal-api.vercel.app/v1/jobs/40/proof');
if (!response.ok) throw new Error(`PROOF_FETCH_FAILED:${response.status}`);
const { data } = await response.json();
const receipt = await client.verifyReceipt(40n, data.bundle);
if (!receipt.publicBundleVerified) throw new Error('PUBLIC_BUNDLE_NOT_VERIFIED');
```

`verifyReceipt(id)` without a bundle reports chain status but sets `publicBundleVerified: null`. With a bundle, it checks the pinned key, all eight public signals against the immutable job, canonical fields, the on-chain digest and a read-only simulation of the deployed native BN254 verifier. This verifies the threshold computation and settlement against the provider's committed snapshot. It does not establish the truth of the provider's source data. `settleJobBundle` accepts the same public proof encoding for a provider-signed settlement.

Run `pnpm sdk:workspace-live` for a real Testnet read and unsigned purchase simulation through the package entry point. Run `pnpm sdk:receipt-live` for historical public proof checks. Neither command signs or broadcasts a transaction. [Observed package evidence](evidence/sdk-workspace-2026-12-17.json) and [CLI live settlement](evidence/cli-live-2026-12-17.json) cover the separate read-only and money paths.
