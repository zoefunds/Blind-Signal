import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { groth16, wtns } from 'snarkjs';
import { commitment, randomField, SIGNALS, FIELD, encodeProof, fieldBytes, hash } from '../packages/zk/encoding.mjs';

const wasm = 'circuits/build/threshold_sum_v1_js/threshold_sum_v1.wasm';
const zkey = 'circuits/build/threshold.zkey';
const vk = JSON.parse(readFileSync('circuits/build/verification_key.json'));
const inventory = [80,40,60,30,55,20,45,15,70,35,25,50,10,40,20,25].map(String);
const revenue = Array.from({ length: 16 }, (_, i) => String((i + 1) * 10000));
const results = [];
const record = (name, extra = {}) => { results.push({ name, status: 'PASS', ...extra }); console.log('PASS', name); };
let fixture;
for (const [name, values, template, threshold, expected] of [
  ['inventory-yes', inventory, '1', '500', '1'], ['inventory-no', inventory, '1', '1000', '0'],
  ['inventory-equality', inventory, '1', '620', '1'], ['revenue-yes', revenue, '2', '1000000', '1'],
  ['revenue-no', revenue, '2', '2000000', '0'], ['zero', Array(16).fill('0'), '1', '1', '0'],
  ['max', Array(16).fill('4294967295'), '1', '68719476720', '1'],
]) {
  const input = { values, salt: randomField(), scope_tag: randomField(), snapshot_version: '1', template_id: template, threshold, job_context: randomField() };
  input.root = await commitment(input);
  const start = performance.now();
  const bundle = await groth16.fullProve(input, wasm, zkey);
  const provingMs = Math.round(performance.now() - start);
  assert.equal(bundle.publicSignals[0], expected);
  assert.equal(bundle.publicSignals.length, 8);
  for (let i = 2; i < 8; i++) assert.equal(bundle.publicSignals[i], input[SIGNALS[i]]);
  assert(await groth16.verify(vk, bundle.publicSignals, bundle.proof));
  record(name, { provingMs });
  if (!fixture) fixture = { input, bundle };
  const publicBundle = { ...bundle, proofHex: encodeProof(bundle.proof).toString('hex'), signalsHex: bundle.publicSignals.map(x => fieldBytes(x).toString('hex')) };
  writeFileSync(`docs/evidence/proof-${name}.json`, JSON.stringify(publicBundle, null, 2));
}
for (let i = 0; i < 8; i++) {
  const signals = [...fixture.bundle.publicSignals];
  signals[i] = ((BigInt(signals[i]) + 1n) % FIELD).toString();
  assert.equal(await groth16.verify(vk, signals, fixture.bundle.proof), false);
  record(`reject-modified-${SIGNALS[i]}`);
}
const mustFail = async (name, input) => {
  let rejected = false;
  try { await wtns.calculate(input, wasm, { type: 'mem' }); } catch { rejected = true; }
  assert(rejected, name); record(name);
};
for (let i = 0; i < 16; i++) {
  const values = [...fixture.input.values]; values[i] = (BigInt(values[i]) + 1n).toString();
  await mustFail(`reject-changed-slot-${i}`, { ...fixture.input, values });
}
for (const [key, value] of [['salt','0'],['threshold','0'],['threshold','68719476736'],['template_id','3'],['snapshot_version','18446744073709551616']]) {
  await mustFail(`reject-${key}-${value}`, { ...fixture.input, [key]: value });
}
for (const value of ['-1', '4294967296']) {
  const input = { ...fixture.input, values: [value, ...fixture.input.values.slice(1)] };
  await mustFail(`reject-record-${value}`, input);
}
writeFileSync('docs/evidence/circuit-tests.json', JSON.stringify({ results, passed: results.length, vkHash: hash(readFileSync('circuits/build/verification_key.json')), publicSignals: SIGNALS }, null, 2));
console.log(`${results.length} circuit/proof checks passed`);
process.exit(0);
