import assert from 'node:assert/strict';
import {createHash,randomInt} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {groth16} from 'snarkjs';
import manifest from '../circuits/artifacts.manifest.json' with {type:'json'};
import {commitment,randomField} from '../packages/zk/encoding.mjs';

const path='apps/web/public/prover/v1/';
function checked(name,key){
 const bytes=new Uint8Array(readFileSync(`${path}${name}`));
 const digest=createHash('sha256').update(bytes).digest('hex');
 assert.equal(digest,manifest.files[key],`Pinned ${name} hash`);
 return bytes;
}
const wasm=checked('threshold_sum_v1.wasm','threshold_sum_v1_js/threshold_sum_v1.wasm');
const zkey=checked('threshold.zkey','threshold.zkey');
const vk=JSON.parse(new TextDecoder().decode(checked('verification_key.json','verification_key.json')));
const input={
 values:Array.from({length:16},()=>String(randomInt(1,100))),
 salt:randomField(),scope_tag:randomField(),snapshot_version:'1',template_id:'1',
 threshold:'500',job_context:randomField(),
};
input.root=await commitment(input);
const originalFetch=globalThis.fetch;
let fetchCalls=0;
globalThis.fetch=async()=>{fetchCalls++;throw new Error('Proving attempted to fetch an artifact again');};
let bundle;
try{bundle=await groth16.fullProve(input,wasm,zkey);}finally{globalThis.fetch=originalFetch;}
assert.equal(fetchCalls,0);
assert.equal(bundle.publicSignals.length,8);
assert.equal(bundle.publicSignals[2],input.root);
assert.equal(bundle.publicSignals[3],input.scope_tag);
assert.equal(bundle.publicSignals[6],input.threshold);
assert.equal(bundle.publicSignals[7],input.job_context);
assert.equal(await groth16.verify(vk,bundle.publicSignals,bundle.proof),true);
console.log(JSON.stringify({checkedWasm:true,checkedZkey:true,checkedVk:true,inMemoryProofVerified:true,artifactRefetches:fetchCalls,passed:true}));
process.exit(0);
