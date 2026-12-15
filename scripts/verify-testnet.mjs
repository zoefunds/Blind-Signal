import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { identity, build, server, Contract, nativeToScVal as sc, scValToNative, rpc, json } from './testnet-lib.mjs';
import { FIELD, fieldBytes } from '../packages/zk/encoding.mjs';
const kp = identity('deployer');
const id = JSON.parse(readFileSync('docs/evidence/verifier-deployment.json')).id;
const results = [];
async function check(name, proof, signals, valid) {
  const sim = await server.simulateTransaction(await build(kp,new Contract(id).call('verify',sc(proof),sc(signals))));
  const accepted = rpc.Api.isSimulationSuccess(sim) && scValToNative(sim.result.retval) === true;
  assert.equal(accepted,valid,name);
  results.push({name, status:'PASS', kind:'RPC_SIMULATION', accepted, error:sim.error??null, resources:rpc.Api.isSimulationSuccess(sim)?sim.transactionData.build().resources.toJSON():null});
  console.log('PASS live simulation',name);
}
for (const name of ['inventory-yes','inventory-no','inventory-equality','revenue-yes','revenue-no','zero','max']) {
  const bundle = JSON.parse(readFileSync(`docs/evidence/proof-${name}.json`));
  await check(name,Buffer.from(bundle.proofHex,'hex'),bundle.signalsHex.map(x=>Buffer.from(x,'hex')),true);
}
const bundle = JSON.parse(readFileSync('docs/evidence/proof-inventory-yes.json'));
const proof = Buffer.from(bundle.proofHex,'hex'), signals = bundle.signalsHex.map(x=>Buffer.from(x,'hex'));
for(let i=0;i<8;i++) {
  const changed = signals.map(x=>Buffer.from(x));changed[i][31]^=1;
  await check(`modified-signal-${i}`,proof,changed,false);
}
const noncanonical = signals.map(x=>Buffer.from(x));noncanonical[0]=Buffer.from(FIELD.toString(16).padStart(64,'0'),'hex');
await check('noncanonical-scalar-r',proof,noncanonical,false);
await check('wrong-signal-count',proof,signals.slice(1),false);
await check('infinity-proof',Buffer.alloc(256),signals,false);
const bad = Buffer.from(proof);bad[0]=255;
await check('malformed-curve-point',bad,signals,false);
const swapped = Buffer.from(proof);proof.copy(swapped,64,96,128);proof.copy(swapped,96,64,96);
await check('wrong-g2-limb-order',swapped,signals,false);
json('docs/evidence/live-verifier-tests.json',{verifier:id,kind:'RPC_SIMULATIONS_NOT_LEDGER_TRANSACTIONS',results,passed:results.length});
