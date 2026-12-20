import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {identity} from './testnet-lib.mjs';
import {deployment} from './protocol-lib.js';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';

// Recover the exact browser-issued run after a listener/API interruption.
// The original hash and terminal job are verified before server reporting.
const browser=JSON.parse(readFileSync('docs/evidence/ui/typed-agent-run-queue-2026-12-20.json','utf8')) as {runId:string;vaultId:string};
const local=JSON.parse(readFileSync(`private/agent-runs/${browser.runId}.json`,'utf8')) as {hash:string;jobId:string;vaultId:string};
const evidence=JSON.parse(readFileSync(`docs/evidence/agent-run-${browser.runId}.json`,'utf8')) as {trace:Array<Record<string,unknown>>};
assert.equal(local.vaultId,browser.vaultId);
assert.match(local.hash,/^[a-f0-9]{64}$/);
const chain=new BlindSignalClient(deployment);
const tx=await chain.server.getTransaction(local.hash);
assert.equal(tx.status,'SUCCESS');
const confirmedId=chain.abi.spec.funcResToNative('create_agent_job',tx.returnValue!) as bigint;
assert.equal(String(confirmedId),local.jobId);
const job=await chain.getJob(confirmedId);
assert.equal(job.terms.funding.tag,'Vault');
assert.equal(String(job.terms.funding.values[0]),browser.vaultId);
assert([2,3].includes(job.status));
assert(evidence.trace.some(event=>event.stage==='SUBMITTED'&&event.hash===local.hash));
assert(evidence.trace.some(event=>event.stage===(job.status===2?'ANSWER_CONFIRMED':'REFUNDED')&&event.jobId===local.jobId));
const key=identity('agent');
const base=process.env.BLINDSIGNAL_API_ORIGIN??'https://blind-signal-api.vercel.app';
const challengeResponse=await fetch(base+'/v1/auth/challenge',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({address:key.publicKey()})});
assert.equal(challengeResponse.status,200);
const challenge=await challengeResponse.json() as {nonce:string;message:string};
const digest=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(challenge.message)])).digest();
const verified=await fetch(base+'/v1/auth/verify',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({nonce:challenge.nonce,address:key.publicKey(),signature:Buffer.from(key.sign(digest)).toString('base64'),client:'cli'})});
assert.equal(verified.status,200);
const token=(await verified.json() as {token:string}).token;
async function request(method:string,path:string,body?:object){
 const response=await fetch(base+path,{method,headers:{authorization:`Bearer ${token}`,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 return {status:response.status,body:await response.json()};
}
const control=await request('GET',`/v1/agent-runs/${browser.runId}/control`);
assert.equal(control.status,200,JSON.stringify(control.body));
if(control.body.state==='RUNNING'){
 const trace=evidence.trace.map(event=>{
  const {stage,serviceId,threshold,hash,jobId,answer}=event;
  return {stage,...(serviceId?{serviceId}:{}),...(threshold?{threshold}:{}),...(hash?{hash}:{}),...(jobId?{jobId}:{}),...(answer===true||answer===false||answer===null?{answer}:{})};
 });
 const report=await request('POST',`/v1/agent-runs/${browser.runId}/report`,{state:'COMPLETED',trace});
 assert.equal(report.status,200,JSON.stringify(report.body));
 assert.equal(report.body.state,'COMPLETED');
}else assert.equal(control.body.state,'COMPLETED');
console.log(JSON.stringify({network:'Stellar Testnet',runId:browser.runId,vaultId:browser.vaultId,hash:local.hash,jobId:local.jobId,jobStatus:job.status,runStatus:'COMPLETED',replaySafe:true,passed:true}));
