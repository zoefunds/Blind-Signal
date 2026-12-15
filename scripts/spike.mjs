import assert from 'node:assert/strict';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { Address } from '@stellar/stellar-sdk';
import { groth16 } from 'snarkjs';
import { identity, Operation, submit, scValToNative, network, json, read, Contract, nativeToScVal as sc, SAC, server, build, rpc } from './testnet-lib.mjs';
import { commitment, randomField, fieldBytes, encodeProof, hash } from '../packages/zk/encoding.mjs';
const deployer = identity('deployer'), buyer = identity('buyer'), provider = identity('provider'), treasury = identity('treasury');
const verifier = JSON.parse(readFileSync('docs/evidence/verifier-deployment.json')).id;
const deploymentPath = 'docs/evidence/spike-deployment.json';
let deployment;
if (!existsSync(deploymentPath)) {
  const wasm = readFileSync('contracts/target/wasm32v1-none/release/blindsignal_spike.wasm');
  const uploaded = await submit(deployer, Operation.uploadContractWasm({ wasm }), 'spike-upload');
  let snapshot;
  if (existsSync('private/spike-snapshot.json')) snapshot = JSON.parse(readFileSync('private/spike-snapshot.json'));
  else {
    snapshot = { values: Array.from({length:16}, (_, i) => String(30+i)), salt: randomField(), scope_tag: randomField(), snapshot_version: '1', template_id: '1', threshold: '500' };
    snapshot.root = await commitment(snapshot);
    writeFileSync('private/spike-snapshot.json', JSON.stringify(snapshot), {mode:0o600, flag:'wx'});
  }
  const terms = {
    buyer: Address.fromString(buyer.publicKey()), provider: Address.fromString(provider.publicKey()), treasury: Address.fromString(treasury.publicKey()),
    asset: Address.fromString(SAC), verifier: Address.fromString(verifier),
    inputs: ['root','scope_tag','snapshot_version','template_id','threshold'].map(k => fieldBytes(snapshot[k])),
  };
  const encodedTerms = sc(terms, {type: Object.fromEntries(Object.keys(terms).map(k => [k, ['symbol', null]]))});
  const result = await submit(deployer, Operation.createCustomContract({ address: Address.fromString(deployer.publicKey()), wasmHash: scValToNative(uploaded.returnValue), constructorArgs: [encodedTerms] }), 'spike-deploy');
  deployment = { id: scValToNative(result.returnValue), verifier, asset: SAC, ledger: result.ledger, wasmHash: hash(wasm), network: await network(), scope: 'PHASE_0_SINGLE_JOB_NOT_FINAL_PROTOCOL' };
  json(deploymentPath, deployment);
} else deployment = JSON.parse(readFileSync(deploymentPath));
const id = deployment.id;
const balances = async () => Object.fromEntries(await Promise.all([['buyer',buyer.publicKey()],['provider',provider.publicKey()],['treasury',treasury.publicKey()],['escrow',id]].map(async ([role,address]) => [role, (await read(deployer,SAC,'balance',[sc(Address.fromString(address))])).toString()])));
const state = await read(deployer,id,'state');
if (state === 0) {
  const before = await balances();
  json('docs/evidence/spike-before-funding.json', before);
  if (BigInt(before.buyer) < 5_000_000n) throw new Error(`OFFICIAL_USDC_FUNDING_REQUIRED: Send at least 0.50 testnet USDC to ${buyer.publicKey()}. Circle faucet request accepted but balance not yet funded.`);
  await submit(buyer, new Contract(id).call('fund'), 'spike-fund');
  const after = await balances();
  assert.equal(BigInt(before.buyer)-BigInt(after.buyer), 5_000_000n);
  assert.equal(BigInt(after.escrow)-BigInt(before.escrow), 5_000_000n);
  json('docs/evidence/spike-after-funding.json', after);
}
if (await read(deployer,id,'state') !== 1) throw new Error('SPIKE_NOT_FUNDED_OR_ALREADY_TERMINAL');
const context = Buffer.from(await read(deployer,id,'context'));
const input = {...JSON.parse(readFileSync('private/spike-snapshot.json')), job_context: BigInt('0x'+context.toString('hex')).toString()};
const bundle = await groth16.fullProve(input, 'circuits/build/threshold_sum_v1_js/threshold_sum_v1.wasm', 'circuits/build/threshold.zkey');
assert(await groth16.verify(JSON.parse(readFileSync('circuits/build/verification_key.json')),bundle.publicSignals,bundle.proof));
json('docs/evidence/spike-public-proof.json', bundle);
const encoded = encodeProof(bundle.proof), signals = bundle.publicSignals.map(fieldBytes);
const before = await balances();
// Tamper only constrained job_tag so exact job-input checks pass, pairing must reject.
const tampered = signals.map(b=>Buffer.from(b)); tampered[1][31] ^= 1;
const invalid = await server.simulateTransaction(await build(provider,new Contract(id).call('settle',sc(encoded),sc(tampered))));
assert(rpc.Api.isSimulationError(invalid));
assert.deepEqual(await balances(),before);
assert.equal(await read(deployer,id,'state'),1);
json('docs/evidence/spike-invalid-proof.json',{status:'SIMULATION_REJECTED_NOT_LEDGER_TRANSACTION',error:invalid.error,before,after:await balances(),state:1});
await submit(provider,new Contract(id).call('settle',sc(encoded),sc(signals)),'spike-settle');
const after = await balances();
assert.equal(BigInt(after.provider)-BigInt(before.provider),4_900_000n);
assert.equal(BigInt(after.treasury)-BigInt(before.treasury),100_000n);
assert.equal(BigInt(before.escrow)-BigInt(after.escrow),5_000_000n);
assert.equal(await read(deployer,id,'state'),2);
const replay = await server.simulateTransaction(await build(provider,new Contract(id).call('settle',sc(encoded),sc(signals))));
assert(rpc.Api.isSimulationError(replay));
assert.deepEqual(await balances(),after);
json('docs/evidence/spike-settlement-balances.json',{before,after,answer:bundle.publicSignals[0],replay:'SIMULATION_REJECTED',status:'PASS'});
console.log('PHASE 0: real full-circuit proof + official Testnet USDC settlement confirmed and reconciled.');
process.exit(0);
