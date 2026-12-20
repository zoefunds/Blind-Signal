import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import postgres from 'postgres';
import {identity} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

// Isolated PostgreSQL/API test. The inserted queue item is a fixture for a
// spent real Testnet vault. This test never asks the agent to sign money.
const base=process.env.TEST_API_ORIGIN??'http://127.0.0.1:3042';
const url=process.env.DATABASE_URL;if(!url)throw new Error('LOCAL_DATABASE_URL_REQUIRED');
const sql=postgres(url,{max:1,prepare:false});
async function login(key){
 const challengeResponse=await fetch(base+'/v1/auth/challenge',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({address:key.publicKey()})});assert.equal(challengeResponse.status,200);
 const challenge=await challengeResponse.json();
 const hash=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(challenge.message)])).digest();
 const signature=Buffer.from(key.sign(hash)).toString('base64');
 const verify=await fetch(base+'/v1/auth/verify',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({nonce:challenge.nonce,address:key.publicKey(),signature,client:'cli'})});assert.equal(verify.status,200);
 return (await verify.json()).token;
}
const request=async(token,method,path,body)=>{const response=await fetch(base+path,{method,headers:{authorization:`Bearer ${token}`,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,body:await response.json()}};
const buyer=identity('buyer'),agent=identity('agent');
const ownerToken=await login(buyer),agentToken=await login(agent);
const objective=JSON.parse(readFileSync('docs/evidence/typed-agent-run-2026-12-20.json','utf8')).objective;
const vaultId=objective.vaultId,runId=randomUUID();
const checks=[];
try{
 const denied=await request(ownerToken,'POST',`/v1/vaults/${vaultId}/agent-runs`,{objective});
 assert.equal(denied.status,409);assert(['VAULT_GROSS_CAP_EXHAUSTED','VAULT_POLICY_INACTIVE'].includes(denied.body.error.code));
 checks.push('Owner creation refuses a real spent or expired Testnet vault before queueing');
 await sql`INSERT INTO agent_runs(id,deployment_id,owner,vault_id,state,objective,trace) VALUES(${runId},${manifest.deploymentId},${buyer.publicKey()},${vaultId},'QUEUED',${sql.json(objective)},'[]'::jsonb)`;
 const ownerList=await request(ownerToken,'GET',`/v1/vaults/${vaultId}/agent-runs`);
 assert.equal(ownerList.status,200);assert.equal(ownerList.body.data[0].id,runId);
 assert.equal((await request(agentToken,'GET',`/v1/vaults/${vaultId}/agent-runs`)).status,403);
 checks.push('Only the verified vault owner can read the queued run');
 assert.equal((await request(ownerToken,'POST','/v1/agent-runs/claim',{vaultId})).status,403);
 const claim=await request(agentToken,'POST','/v1/agent-runs/claim',{vaultId});assert.equal(claim.status,200);assert.equal(claim.body.run.id,runId);
 assert.equal((await request(agentToken,'POST','/v1/agent-runs/claim',{vaultId})).body.run,null);
 checks.push('Only the on-chain agent signer can claim a queued run, exactly once');
 const event={stage:'POLICY_VALIDATED'};
 assert.equal((await request(agentToken,'POST',`/v1/agent-runs/${runId}/report`,{state:'RUNNING',trace:[{...event,values:['private'] }]})).status,400);
 const first=await request(agentToken,'POST',`/v1/agent-runs/${runId}/report`,{state:'RUNNING',trace:[event]});assert.equal(first.status,200);
 assert.equal((await request(agentToken,'POST',`/v1/agent-runs/${runId}/report`,{state:'RUNNING',trace:[]})).status,409);
 assert.equal((await request(agentToken,'POST',`/v1/agent-runs/${runId}/report`,{state:'COMPLETED',trace:[event]})).status,409);
 checks.push('Agent reports accept only public append-only trace and cannot claim completion without a terminal chain job');
 const stop=await request(ownerToken,'POST',`/v1/agent-runs/${runId}/stop`,{});assert.equal(stop.status,200);assert.equal(stop.body.stopRequested,true);
 const lateHeartbeat=await request(agentToken,'POST',`/v1/agent-runs/${runId}/report`,{state:'RUNNING',trace:[event]});
 assert.equal(lateHeartbeat.status,200);assert.equal(lateHeartbeat.body.stopRequested,true);
 const control=await request(agentToken,'GET',`/v1/agent-runs/${runId}/control`);assert.equal(control.body.stopRequested,true);
 const terminal=await request(agentToken,'POST',`/v1/agent-runs/${runId}/report`,{state:'STOPPED',trace:[event],errorCode:'RUN_STOPPED'});assert.equal(terminal.status,200);
 checks.push('Owner stop survives a concurrent agent heartbeat and terminal report retains trace');
 const noMore=await request(agentToken,'POST',`/v1/agent-runs/${runId}/report`,{state:'COMPLETED',trace:[event]});assert.equal(noMore.status,409);
 checks.push('Terminal run cannot be rewritten as completed');
 console.log(JSON.stringify({mode:'isolated local PostgreSQL; real spent Testnet vault; no financial signing',vaultId,runId,checks,passed:true}));
}finally{await sql`DELETE FROM agent_runs WHERE id=${runId} AND deployment_id=${manifest.deploymentId}`;await sql.end();}
