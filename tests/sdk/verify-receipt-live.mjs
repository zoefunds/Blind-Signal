import assert from 'node:assert/strict';
import { BlindSignalClient } from '../../packages/sdk/src/index.ts';
import manifest from '../../deployments/testnet.json' with { type: 'json' };

// Historical public Testnet receipt; read-only RPC simulations and API reads.
const client = new BlindSignalClient(manifest);
const response = await fetch('https://blind-signal-api.vercel.app/v1/jobs/39/proof', {
  signal: AbortSignal.timeout(30000),
});
assert.equal(response.status, 200);
const row = (await response.json()).data;
assert.equal(row.job_id, '39');
const bundle = row.bundle;
let checks = 0;
const verified = await client.verifyReceipt(39n, bundle);
assert.equal(verified.chainTerminal, true);
assert.equal(verified.proofVerifiedOnChain, true);
assert.equal(verified.publicBundleVerified, true);
checks++;
const landingResponse = await fetch('https://blind-signal-api.vercel.app/v1/jobs/49/proof', {
  signal: AbortSignal.timeout(30000),
});
assert.equal(landingResponse.status, 200);
const landingRow = (await landingResponse.json()).data;
assert.equal(landingRow.job_id, '49');
const landingReceipt = await client.verifyReceipt(49n, landingRow.bundle);
assert.equal(landingReceipt.chainTerminal, true);
assert.equal(landingReceipt.proofVerifiedOnChain, true);
assert.equal(landingReceipt.publicBundleVerified, true);
checks++;
const chainOnly = await client.verifyReceipt(39n);
assert.equal(chainOnly.publicBundleVerified, null);
checks++;
await assert.rejects(() => client.verifyReceipt(39n, { ...bundle, vkHash: '0'.repeat(64) }), /PROOF_VK_MISMATCH/);
checks++;
const changedSignal = [...bundle.signalsHex];
changedSignal[2] = '0'.repeat(64);
await assert.rejects(() => client.verifyReceipt(39n, { ...bundle, signalsHex: changedSignal }), /PROOF_SIGNALS_JOB_MISMATCH/);
checks++;
const changedProof = `${bundle.proofHex[0] === '0' ? '1' : '0'}${bundle.proofHex.slice(1)}`;
await assert.rejects(() => client.verifyReceipt(39n, { ...bundle, proofHex: changedProof }), /PROOF_DIGEST_MISMATCH/);
checks++;
await assert.rejects(() => client.verifyReceipt(38n, bundle), /PROOF_SIGNALS_JOB_MISMATCH/);
checks++;
const refunded = await client.verifyReceipt(36n);
assert.equal(refunded.chainTerminal, true);
assert.equal(refunded.proofVerifiedOnChain, false);
assert.equal(refunded.publicBundleVerified, null);
checks++;
console.log(JSON.stringify({ network: 'Stellar Testnet', mode: 'public historical proofs, read-only RPC and API', jobIds: ['39', '49'], checks, passed: true }));
