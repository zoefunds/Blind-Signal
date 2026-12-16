import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
const manifest=JSON.parse(readFileSync(new URL('../circuits/artifacts.manifest.json',import.meta.url),'utf8'));
const files=[['threshold_sum_v1_js/threshold_sum_v1.wasm','threshold_sum_v1.wasm'],['threshold.zkey','threshold.zkey'],['verification_key.json','verification_key.json']];
for(const [source,name] of files){
 const digest=createHash('sha256').update(readFileSync(new URL(`../apps/web/public/prover/v1/${name}`,import.meta.url))).digest('hex');
 if(digest!==manifest.files[source])throw new Error(`PUBLIC_PROVER_ARTIFACT_MISMATCH:${name}`);
}
console.log('Pinned browser proving artifacts verified');
