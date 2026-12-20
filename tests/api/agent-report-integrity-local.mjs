import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import postgres from 'postgres';
import {identity} from '../../scripts/testnet-lib.mjs';
import {deployment} from '../../scripts/protocol-lib.js';
import {BlindSignalClient} from '../../packages/sdk/src/index.ts';

// Isolated local API/DB fixture backed by real public Testnet job #62. The
// fixture never claims a new chain job and neither signs nor broadcasts money.
const base=process.env.TEST_API_ORIGIN??'http://127.0.0.1:3042';
const databaseUrl=process.env.DATABASE_URL;
if(!databaseUrl)throw new Error('LOCAL_DATABASE_URL_REQUIRED');
const evidence=JSON.parse(readFileSync('docs/evidence/typed-agent-run-2026-12-20.json','utf8'));
const publicTrace=JSON.parse(readFileSync(`docs/evidence/agent-run-${evidence.runId}.json`,'utf8')).trace.map(event=>{
 const {stage,serviceId,threshold,hash,jobId,answer}=event;
 return {stage,...(serviceId?{serviceId}:{}),...(threshold?{threshold}:{}),...(hash?{hash}:{}),...(jobId?{jobId}:{}),...(answer===null||typeof answer==='boolean'?{answer}:{})};
});
const chain=new BlindSignalClient(deployment);
const job=await chain.getJob(BigInt(evidence.jobId));
const sql=postgres(databaseUrl,{max:1,prepare:false});
const runId=randomUUID();
const key=identity('agent');
async function request(token,body){
 const response=await fetch(base+`/v1/agent-runs/${runId}/report`,{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify(body)});
 return {status:response.status,body:await response.json()};
}
const challenge=await (await fetch(base+'/v1/auth/challenge',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({address:key.publicKey()})})).json();
const digest=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(challenge.message)])).digest();
const verify=await fetch(base+'/v1/auth/verify',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({nonce:challenge.nonce,address:key.publicKey(),signature:Buffer.from(key.sign(digest)).toString('base64'),client:'cli'})});
assert.equal(verify.status,200);
const token=(await verify.json()).token;
try{
 await sql`INSERT INTO agent_runs(id,deployment_id,owner,vault_id,state,objective,trace,created_at) VALUES(${runId},${deployment.deploymentId},${evidence.owner},${evidence.vaultId},'RUNNING',${sql.json({...evidence.objective,threshold:'500'})},'[]'::jsonb,${new Date(Number(job.terms.created_at-10n)*1000)})`;
 const wrongObjective=await request(token,{state:'COMPLETED',trace:publicTrace});
 assert.equal(wrongObjective.status,409,JSON.stringify(wrongObjective.body));
 assert.equal(wrongObjective.body.error.code,'AGENT_TERMINAL_OBJECTIVE_MISMATCH');
 await sql`UPDATE agent_runs SET objective=${sql.json(evidence.objective)} WHERE id=${runId}`;
 const missingHash=await request(token,{state:'COMPLETED',trace:publicTrace.filter(event=>event.stage!=='SUBMITTED')});
 assert.equal(missingHash.status,409,JSON.stringify(missingHash.body));
 assert.equal(missingHash.body.error.code,'AGENT_TERMINAL_TRACE_MISMATCH');
 const valid=await request(token,{state:'COMPLETED',trace:publicTrace});
 assert.equal(valid.status,200,JSON.stringify(valid.body));
 assert.equal(valid.body.state,'COMPLETED');
 const [row]=await sql`SELECT state,trace FROM agent_runs WHERE id=${runId}`;
 assert.equal(row.state,'COMPLETED');assert.equal(row.trace.length,publicTrace.length);
 console.log(JSON.stringify({network:'Stellar Testnet',mode:'isolated PostgreSQL API fixture using real job #62, no financial signer',realJobId:evidence.jobId,wrongObjectiveStatus:wrongObjective.status,missingHashStatus:missingHash.status,validReportStatus:valid.status,passed:true}));
}finally{await sql`DELETE FROM agent_runs WHERE id=${runId}`;await sql.end();}
