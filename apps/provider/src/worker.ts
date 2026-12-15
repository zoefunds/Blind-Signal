import {readFileSync,existsSync} from 'node:fs';
import {groth16} from 'snarkjs';
import {identity,openPrivate,json} from '../../../scripts/testnet-lib.mjs';
import {readChain,writeChain,ledgerNow,deployment} from '../../../scripts/protocol-lib.js';
import {commitment,encodeProof,fieldBytes,hash} from '../../../packages/zk/encoding.mjs';
import type {Job,Counters} from '../../../packages/contracts/src/types.ts';
const provider=identity('provider');
const artifacts=JSON.parse(readFileSync('circuits/artifacts.manifest.json','utf8'));
for(const path of ['threshold_sum_v1_js/threshold_sum_v1.wasm','threshold.zkey','verification_key.json'])if(hash(readFileSync(`circuits/build/${path}`))!==artifacts.files[path])throw new Error('ARTIFACT_HASH_MISMATCH');
const vk=JSON.parse(readFileSync('circuits/build/verification_key.json','utf8'));
const services=JSON.parse(readFileSync('fixtures/services.json','utf8')) as {id:string;key:string}[];
const failures=new Map<string,number>();let stopping=false;process.on('SIGINT',()=>{stopping=true;});process.on('SIGTERM',()=>{stopping=true;});
export async function processJob(id:bigint){
 const job=await readChain<Job>('get_job',{id});if(job.status!==1||job.terms.provider!==provider.publicKey()||job.terms.expires_at<=await ledgerNow())return;
 const service=services.find(s=>s.id===job.terms.service_id.toString());if(!service||service.key==='timeout')return;
 const version=job.terms.snapshot.data.version.toString();const versioned=`private/${service.key}-snapshot-v${version}.enc.json`;const file=existsSync(versioned)?versioned:`private/${service.key}-snapshot.enc.json`;
 const snapshot=openPrivate(file);if(snapshot.snapshot_version!==version||snapshot.root!==BigInt('0x'+Buffer.from(job.terms.snapshot.data.root).toString('hex')).toString()||await commitment(snapshot)!==snapshot.root)throw new Error('PRIVATE_SNAPSHOT_MISMATCH');
 console.log(JSON.stringify({stage:'PROVING_LOCAL',jobId:id.toString(),source:'PROVIDER_REPORTED'}));
 const started=Date.now();const result=await groth16.fullProve({...snapshot,threshold:job.terms.threshold.toString(),job_context:BigInt('0x'+Buffer.from(job.context).toString('hex')).toString()},'circuits/build/threshold_sum_v1_js/threshold_sum_v1.wasm','circuits/build/threshold.zkey');
 if(!await groth16.verify(vk,result.publicSignals,result.proof))throw new Error('LOCAL_PROOF_REJECTED');
 const fresh=await readChain<Job>('get_job',{id});if(fresh.status!==1||fresh.terms.expires_at<=await ledgerNow())return;
 const proof=encodeProof(result.proof),signals=result.publicSignals.map(fieldBytes);
 await writeChain(provider,'settle_job',{id,proof,signals},`worker-${deployment.deploymentId.slice(0,12)}-${id}-settle`);
 const terminal=await readChain<Job>('get_job',{id});if(terminal.status!==2)throw new Error('SETTLEMENT_NOT_CONFIRMED');
 json(`docs/evidence/worker-job-${id}.json`,{jobId:id.toString(),deploymentId:deployment.deploymentId,status:'CONFIRMED_SETTLEMENT',provingMs:Date.now()-started,answer:terminal.answer,proofHex:proof.toString('hex'),signalsHex:signals.map((s:Buffer)=>s.toString('hex'))});console.log(JSON.stringify({stage:'SETTLED_ON_CHAIN',jobId:id.toString()}));
}
async function run(){do{const c=await readChain<Counters>('get_counters');if(c.jobs>1000n)throw new Error('SCAN_BOUND_EXCEEDED');for(let id=1n;id<=c.jobs&&!stopping;id++){if((failures.get(String(id))??0)>=3)continue;try{await processJob(id);}catch{failures.set(String(id),(failures.get(String(id))??0)+1);console.error(JSON.stringify({jobId:String(id),stage:'FAILED_CLOSED',message:'Review local snapshot, artifact, or transaction evidence. Private inputs omitted.'}));}}if(!process.argv.includes('--watch'))break;await new Promise(r=>setTimeout(r,10000));}while(!stopping);process.exit(0);}
if(process.argv[1]?.endsWith('/provider/src/worker.ts'))void run().catch(()=>{console.error('Provider halted safely; inspect configuration without logging private inputs.');process.exit(1);});
