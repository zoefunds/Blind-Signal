import assert from 'node:assert/strict';
import { Account, Contract, Keypair, TransactionBuilder } from '@stellar/stellar-sdk';
import { BlindSignalClient } from '../../packages/sdk/src/index.ts';
import manifest from '../../deployments/testnet.json' with { type: 'json' };

// Isolated wallet/RPC stubs. No transaction leaves this process.
const keypair = Keypair.random();
const args = new BlindSignalClient(manifest).abi.spec.funcArgsToScVals('refund_job', { id: 1n });
const tx = new TransactionBuilder(new Account(keypair.publicKey(), '1'), {
  fee: '1000', networkPassphrase: manifest.networkPassphrase,
}).addOperation(new Contract(manifest.protocolId).call('refund_job', ...args)).setTimeout(180).build();
tx.sign(keypair);
const original = {
  service_id: 1n, snapshot_version: 3n, root: new Uint8Array(32).fill(1),
  scope_tag: new Uint8Array(32).fill(2), template_id: 1, threshold: 500n,
  price: 5_000_000n, valid_until: 1_000n,
};
let checks = 0;

const signOnly = new BlindSignalClient(manifest, {
  publicKey: keypair.publicKey(), networkPassphrase: manifest.networkPassphrase,
  signTransaction: async () => tx.toXDR(),
});
signOnly.buildMutation = async () => ({ transaction: tx, resourceFee: '0' });
let signOnlySends = 0;
signOnly.server.sendTransaction = async () => { signOnlySends++; throw new Error('UNEXPECTED_SEND'); };
const signedOnly = await signOnly.signMutation('refund_job', { id: 1n });
assert.equal(signedOnly.hash, Buffer.from(tx.hash()).toString('hex'));
assert.equal(signedOnly.signedXdr, tx.toXDR());
assert.equal(signOnlySends, 0);
checks++;

async function run(method, quote, fresh, expected, allowSend = false) {
  const client = new BlindSignalClient(manifest, {
    publicKey: keypair.publicKey(), networkPassphrase: manifest.networkPassphrase,
    signTransaction: async () => tx.toXDR(),
  });
  let callbacks = 0, sends = 0, refreshes = 0;
  client.buildMutation = async () => ({ transaction: tx, resourceFee: '0' });
  client.quote = async (id, threshold) => {
    refreshes++;
    assert.equal(id, original.service_id);
    assert.equal(threshold, original.threshold);
    if (fresh instanceof Error) throw fresh;
    return fresh;
  };
  client.server.sendTransaction = async () => {
    sends++;
    return { status: 'ERROR' };
  };
  const action = () => client.mutate(method, { quote }, async (hash, signedXdr) => {
    assert.equal(hash, Buffer.from(tx.hash()).toString('hex'));
    assert.equal(signedXdr, tx.toXDR());
    callbacks++;
  });
  await assert.rejects(action, expected);
  assert.equal(callbacks, 1, 'signed envelope must be persisted before quote recheck');
  assert.equal(sends, allowSend ? 1 : 0);
  assert.equal(refreshes, method === 'refund_job' ? 0 : 1);
  checks++;
}

await run('create_direct_job', original, { ...original, valid_until: 1_110n }, /QUOTE_EXPIRED_AFTER_SIGNING/);
await run('create_agent_job', original, { ...original, valid_until: 1_110n }, /QUOTE_EXPIRED_AFTER_SIGNING/);
await run('create_direct_job', original, { ...original, price: 5_000_001n, valid_until: 1_050n }, /QUOTE_CHANGED_AFTER_SIGNING/);
await run('create_agent_job', original, { ...original, root: new Uint8Array(32).fill(3), valid_until: 1_050n }, /QUOTE_CHANGED_AFTER_SIGNING/);
await run('create_direct_job', original, new Error('RPC_UNAVAILABLE'), /QUOTE_RECHECK_UNAVAILABLE/);
await run('create_direct_job', original, { ...original, valid_until: 1_050n }, /TX_REJECTED/, true);
await run('refund_job', undefined, undefined, /TX_REJECTED/, true);

const bounded = new BlindSignalClient(manifest);
bounded.assertNetwork = async () => {};
bounded.server.getAccount = async () => new Account(keypair.publicKey(), '2');
const purchase = await bounded.transaction('create_direct_job', {
  buyer: keypair.publicKey(), quote: original,
}, keypair.publicKey());
assert.equal(purchase.timeBounds?.maxTime, original.valid_until.toString());
assert.equal(purchase.timeBounds?.minTime, '0');
checks++;
purchase.sign(keypair);
bounded.verifyDeployment = async () => {};
bounded.server.getTransaction = async () => ({ status: 'NOT_FOUND' });
bounded.ledger = async () => ({ sequence: 42, timestamp: 1_000n });
let recoverySends = 0;
bounded.server.sendTransaction = async () => { recoverySends++; return { status: 'PENDING' }; };
await assert.rejects(
  () => bounded.recoverSigned('create_direct_job', Buffer.from(purchase.hash()).toString('hex'), purchase.toXDR(), keypair.publicKey()),
  /SAVED_PURCHASE_EXPIRED/,
);
assert.equal(recoverySends, 0);
checks++;
bounded.ledger = async () => ({ sequence: 43, timestamp: 900n });
bounded.quote = async () => ({ ...original, price: 5_000_001n, valid_until: 1_050n });
await assert.rejects(
  () => bounded.recoverSigned('create_direct_job', Buffer.from(purchase.hash()).toString('hex'), purchase.toXDR(), keypair.publicKey()),
  /SAVED_PURCHASE_CHANGED/,
);
assert.equal(recoverySends, 0);
checks++;
bounded.quote = async () => { throw new Error('RPC_UNAVAILABLE'); };
await assert.rejects(
  () => bounded.recoverSigned('create_direct_job', Buffer.from(purchase.hash()).toString('hex'), purchase.toXDR(), keypair.publicKey()),
  /SAVED_PURCHASE_RECHECK_UNAVAILABLE/,
);
assert.equal(recoverySends, 0);
checks++;
bounded.quote = async () => ({ ...original, valid_until: 1_050n });
bounded.server.sendTransaction = async () => { recoverySends++; return { status: 'ERROR' }; };
await assert.rejects(
  () => bounded.recoverSigned('create_direct_job', Buffer.from(purchase.hash()).toString('hex'), purchase.toXDR(), keypair.publicKey()),
  /TX_REJECTED/,
);
assert.equal(recoverySends, 1);
checks++;
const agentPurchase = await bounded.transaction('create_agent_job', { id: 1n, quote: original }, keypair.publicKey());
agentPurchase.sign(keypair);
bounded.quote = async () => ({ ...original, snapshot_version: 4n, valid_until: 1_050n });
await assert.rejects(
  () => bounded.recoverSigned('create_agent_job', Buffer.from(agentPurchase.hash()).toString('hex'), agentPurchase.toXDR(), keypair.publicKey()),
  /SAVED_PURCHASE_CHANGED/,
);
assert.equal(recoverySends, 1);
checks++;
console.log(JSON.stringify({ mode: 'isolated wallet/RPC; no network broadcast', checks, passed: true }));
