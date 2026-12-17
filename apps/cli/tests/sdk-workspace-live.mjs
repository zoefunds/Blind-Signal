import assert from 'node:assert/strict';
import { BlindSignalClient } from '@blindsignal/sdk';
import manifest from '../../../deployments/testnet.json' with { type: 'json' };

const client = new BlindSignalClient(manifest);
const services = await client.listServices({ template: 'inventory', fresh: true });
assert(services.some(service => service.id === 1n));
assert(services.every(service => service.active && service.terms.template_id === 1));
const quote = await client.quote(1n, 500n);
const { expiresAt: _expiresAt, fee: _fee, payout: _payout, asOfLedger: _asOfLedger, ...terms } = quote;
const source = 'GALCPA72FM57TDXEMPWJMZD2TEBCV42KHNDVSJFYBQRJVIQHMLERQCVH';
const prepared = await client.buildDirectJob(terms, source);
assert.equal(prepared.transaction.source, source);
assert.equal(prepared.transaction.timeBounds?.maxTime, terms.valid_until.toString());
assert(BigInt(prepared.resourceFee) > 0n);
assert.throws(() => client.registerProvider(new Uint8Array(32)), /SIGNER_REQUIRED/);
const capped = new BlindSignalClient(manifest);
capped.getCounters = async () => ({ services: 101n, jobs: 0n, vaults: 0n });
await assert.rejects(() => capped.listServices(), /SERVICE_LIST_LIMIT/);
const response = await fetch('https://blind-signal-api.vercel.app/v1/jobs/40/proof', { signal: AbortSignal.timeout(30000) });
assert.equal(response.status, 200);
const bundle = (await response.json()).data.bundle;
await assert.rejects(() => client.settleJobBundle(40n, bundle), /SIGNER_REQUIRED/);
assert.throws(() => client.settleJobBundle(40n, { ...bundle, vkHash: '0'.repeat(64) }), /PROOF_VK_MISMATCH/);
assert.throws(() => client.settleJobBundle(40n, { ...bundle, signalsHex: [] }), /PROOF_SIGNAL_COUNT/);
console.log(JSON.stringify({ network: 'Stellar Testnet', package: '@blindsignal/sdk',
  mode: 'read-only RPC and purchase simulation; no signature or broadcast',
  freshInventoryServices: services.length, serviceId: quote.service_id.toString(),
  snapshotVersion: quote.snapshot_version.toString(), preparedFeeAtomicXlm: prepared.transaction.fee,
  checks: 9, passed: true }));
