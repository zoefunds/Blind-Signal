import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {Keypair,TransactionBuilder,type Transaction} from '@stellar/stellar-sdk';
import postgres from 'postgres';
import {groth16} from 'snarkjs';
import {BlindSignalClient} from '../../../packages/sdk/src/index.ts';
import {commitment,encodeProof,fieldBytes,hash} from '../../../packages/zk/encoding.mjs';
import type {Job} from '../../../packages/contracts/src/types.ts';
import manifest from '../../../deployments/testnet.json' with {type:'json'};
import fixtures from '../../../fixtures/services.json' with {type:'json'};
const secret=process.env.BLINDSIGNAL_PROVIDER_SECRET;
const snapshotsRaw=process.env.BLINDSIGNAL_PROVIDER_SNAPSHOTS;
const databaseUrl=process.env.DATABASE_URL;
const indexToken=process.env.BLINDSIGNAL_INDEX_CRON_SECRET;
const indexOrigin=process.env.BLINDSIGNAL_API_ORIGIN??'https://blind-signal-api.vercel.app';
if(!['https://blind-signal-api.vercel.app','http://api:3001'].includes(indexOrigin))throw new Error('UNTRUSTED_INDEX_ORIGIN');
if(!secret||!snapshotsRaw||!databaseUrl||!indexToken)throw new Error('DEMO_PROVIDER_CONFIGURATION_REQUIRED');
const key=Keypair.fromSecret(secret);
const known=fixtures.filter(s=>s.key!=='timeout');
if(!known.every(s=>s.provider===key.publicKey()))throw new Error('PROVIDER_IDENTITY_MISMATCH');
const snapshots=JSON.parse(snapshotsRaw) as Record<string,Record<string,{values:string[];salt:string;scope_tag:string;snapshot_version:string;template_id:string;root:string}>>;
const artifacts=JSON.parse(readFileSync('circuits/artifacts.manifest.json','utf8')) as {files:Record<string,string>};
for(const path of ['threshold_sum_v1_js/threshold_sum_v1.wasm','threshold.zkey','verification_key.json'])if(hash(readFileSync(`circuits/build/${path}`))!==artifacts.files[path])throw new Error('ARTIFACT_HASH_MISMATCH');
const vk=JSON.parse(readFileSync('circuits/build/verification_key.json','utf8'));
const client=new BlindSignalClient(manifest,{publicKey:key.publicKey(),networkPassphrase:manifest.networkPassphrase,signTransaction:async xdr=>{const tx=TransactionBuilder.fromXDR(xdr,manifest.networkPassphrase) as Transaction;tx.sign(key);return tx.toXDR();}});
const sql=postgres(databaseUrl,{max:2,idle_timeout:10,connect_timeout:10,prepare:false});
const terminalJobs=new Set<string>();let stopping=false;process.on('SIGTERM',()=>{stopping=true;});process.on('SIGINT',()=>{stopping=true;});
type Stage='PROVING_LOCAL'|'PROOF_VERIFIED_LOCAL'|'SETTLEMENT_SUBMITTED'|'SETTLEMENT_UNRESOLVED'|'SETTLEMENT_CONFIRMED'|'SETTLEMENT_FAILED'|'PROVIDER_ERROR';
async function report(id:bigint,stage:Stage,txHash:string|null=null){
 try{await sql`INSERT INTO provider_job_telemetry(deployment_id,job_id,provider,stage,tx_hash) VALUES(${manifest.deploymentId},${String(id)},${key.publicKey()},${stage},${txHash}) ON CONFLICT(deployment_id,job_id) DO UPDATE SET stage=EXCLUDED.stage,tx_hash=COALESCE(EXCLUDED.tx_hash,provider_job_telemetry.tx_hash),updated_at=now()`;}
 catch{console.error(JSON.stringify({stage:'TELEMETRY_WRITE_FAILED',jobId:String(id)}));}
}
async function processJob(id:bigint){
 if(terminalJobs.has(String(id)))return;
 const job=await client.getJob(id);if(job.status!==1){terminalJobs.add(String(id));return;}if(job.terms.provider!==key.publicKey())return;
 const selected=known.find(s=>s.id===job.terms.service_id.toString());if(!selected)return;
 const ledger=await client.ledger();if(job.terms.expires_at<=ledger.timestamp)return;
 const prior=await sql`SELECT tx_hash,status FROM provider_submissions WHERE deployment_id=${manifest.deploymentId} AND job_id=${String(id)}`;
 if(prior.length&&prior[0].status!=='FAILED'){
  const tx=await client.server.getTransaction(prior[0].tx_hash);
  if(tx.status==='SUCCESS'){
   await sql`UPDATE provider_submissions SET status='CONFIRMED',updated_at=now() WHERE deployment_id=${manifest.deploymentId} AND job_id=${String(id)}`;
   await report(id,'SETTLEMENT_CONFIRMED',prior[0].tx_hash);
   terminalJobs.add(String(id));return;
  }
  if(tx.status==='FAILED'){await sql`UPDATE provider_submissions SET status='FAILED',updated_at=now() WHERE deployment_id=${manifest.deploymentId} AND job_id=${String(id)}`;await report(id,'SETTLEMENT_FAILED',prior[0].tx_hash);}
  else {await report(id,'SETTLEMENT_UNRESOLVED',prior[0].tx_hash);console.log(JSON.stringify({stage:'SETTLEMENT_UNRESOLVED',jobId:String(id),hash:prior[0].tx_hash}));return;}
 }
 const worker=randomUUID();
 const lease=await sql`INSERT INTO worker_leases(deployment_id,operation,worker,expires_at) VALUES(${manifest.deploymentId},'provider-prove',${worker},now()+interval '4 minutes') ON CONFLICT(deployment_id,operation) DO UPDATE SET worker=EXCLUDED.worker,expires_at=EXCLUDED.expires_at,attempts=worker_leases.attempts+1 WHERE worker_leases.expires_at<now() RETURNING worker`;
 if(lease.length!==1)return;
 const heartbeat=setInterval(()=>void sql`UPDATE worker_leases SET expires_at=now()+interval '4 minutes' WHERE deployment_id=${manifest.deploymentId} AND operation='provider-prove' AND worker=${worker}`.catch(()=>console.error(JSON.stringify({stage:'PROVIDER_LEASE_HEARTBEAT_FAILED',jobId:String(id)}))),60000);
 try{
 const version=String(job.terms.snapshot.data.version),snapshot=snapshots[selected.key]?.[version];
 if(!snapshot||snapshot.snapshot_version!==version||snapshot.template_id!==String(job.terms.template_id))throw new Error('SNAPSHOT_VERSION_UNAVAILABLE');
 if(snapshot.root!==BigInt('0x'+Buffer.from(job.terms.snapshot.data.root).toString('hex')).toString()||snapshot.root!==await commitment(snapshot))throw new Error('PRIVATE_SNAPSHOT_MISMATCH');
 await report(id,'PROVING_LOCAL');
 console.log(JSON.stringify({stage:'PROVING_LOCAL',jobId:String(id),snapshotVersion:version}));
 const bundle=await groth16.fullProve({...snapshot,threshold:job.terms.threshold.toString(),job_context:BigInt('0x'+Buffer.from(job.context).toString('hex')).toString()},'circuits/build/threshold_sum_v1_js/threshold_sum_v1.wasm','circuits/build/threshold.zkey');
 if(!await groth16.verify(vk,bundle.publicSignals,bundle.proof))throw new Error('PROOF_REJECTED_LOCALLY');
 await report(id,'PROOF_VERIFIED_LOCAL');
 const fresh=await client.getJob(id);if(fresh.status!==1||(await client.ledger()).timestamp>=fresh.terms.expires_at)return;
 const result=await client.settleJob(id,encodeProof(bundle.proof),bundle.publicSignals.map(fieldBytes),async hash=>{
  const reserved=await sql`INSERT INTO provider_submissions(deployment_id,job_id,tx_hash,status) VALUES(${manifest.deploymentId},${String(id)},${hash},'SUBMITTED') ON CONFLICT(deployment_id,job_id) DO UPDATE SET tx_hash=EXCLUDED.tx_hash,status='SUBMITTED',updated_at=now() WHERE provider_submissions.status='FAILED' RETURNING tx_hash`;
  if(reserved.length!==1)throw new Error('SETTLEMENT_ALREADY_SUBMITTED');
  await report(id,'SETTLEMENT_SUBMITTED',hash);
 });
 if(result.status==='PENDING'){await report(id,'SETTLEMENT_UNRESOLVED',result.hash);console.log(JSON.stringify({stage:'SETTLEMENT_PENDING',jobId:String(id),hash:result.hash}));return;}
 await sql`UPDATE provider_submissions SET status='CONFIRMED',updated_at=now() WHERE deployment_id=${manifest.deploymentId} AND job_id=${String(id)}`;
 await report(id,'SETTLEMENT_CONFIRMED',result.hash);
 const terminal=await client.getJob(id);if(terminal.status!==2)throw new Error('SETTLEMENT_STATE_MISMATCH');
 terminalJobs.add(String(id));
 console.log(JSON.stringify({stage:'SETTLED_ON_CHAIN',jobId:String(id),hash:result.hash,answer:terminal.answer}));
 }finally{
  clearInterval(heartbeat);
  await sql`DELETE FROM worker_leases WHERE deployment_id=${manifest.deploymentId} AND operation='provider-prove' AND worker=${worker}`;
 }
}
await client.verifyDeployment();console.log(JSON.stringify({stage:'DEMO_PROVIDER_READY',deploymentId:manifest.deploymentId,provider:key.publicKey(),knownServices:known.map(s=>s.id)}));
let lastIndex=0;
while(!stopping){
 if(Date.now()-lastIndex>=60000){
  try{const response=await fetch(`${indexOrigin}/internal/index`,{method:'POST',headers:{Authorization:`Bearer ${indexToken}`},signal:AbortSignal.timeout(240000)});
   if(!response.ok)throw new Error('INDEX_HTTP_ERROR');
   const result=await response.json();console.log(JSON.stringify({stage:'INDEX_REFRESHED',result}));lastIndex=Date.now();
  }catch{console.error(JSON.stringify({stage:'INDEX_REFRESH_FAILED'}));}
 }
 try{
 await sql`INSERT INTO provider_presence(deployment_id,address) VALUES(${manifest.deploymentId},${key.publicKey()}) ON CONFLICT(deployment_id,address) DO UPDATE SET last_seen=now()`;
 const counters=await client.getCounters();if(counters.jobs>10000n)throw new Error('JOB_SCAN_BOUND_EXCEEDED');
 for(let id=counters.jobs>100n?counters.jobs-99n:1n;id<=counters.jobs&&!stopping;id++)try{await processJob(id);}catch{await report(id,'PROVIDER_ERROR');console.error(JSON.stringify({stage:'JOB_FAILED_CLOSED',jobId:String(id)}));}
 }catch{console.error(JSON.stringify({stage:'POLL_FAILED'}));}await new Promise(r=>setTimeout(r,15000));}
await sql.end();
console.log(JSON.stringify({stage:'DEMO_PROVIDER_STOPPED'}));
