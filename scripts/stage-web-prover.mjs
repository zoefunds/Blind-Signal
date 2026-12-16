import {createHash} from 'node:crypto';
import {copyFileSync,mkdirSync,readFileSync} from 'node:fs';
const manifest=JSON.parse(readFileSync('circuits/artifacts.manifest.json','utf8'));
const files=[['threshold_sum_v1_js/threshold_sum_v1.wasm','threshold_sum_v1.wasm'],['threshold.zkey','threshold.zkey'],['verification_key.json','verification_key.json']];
mkdirSync('apps/web/public/prover/v1',{recursive:true});
for(const [source,name] of files){
 const bytes=readFileSync(`circuits/build/${source}`);
 const digest=createHash('sha256').update(bytes).digest('hex');
 if(digest!==manifest.files[source])throw new Error(`PINNED_PROVER_ARTIFACT_MISMATCH:${source}`);
 copyFileSync(`circuits/build/${source}`,`apps/web/public/prover/v1/${name}`);
}
console.log('Pinned browser proving artifacts staged');
