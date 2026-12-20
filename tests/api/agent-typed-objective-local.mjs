import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import postgres from 'postgres';
import {identity} from '../../scripts/testnet-lib.mjs';
import {deployment} from '../../scripts/protocol-lib.js';
import {BlindSignalClient,hex} from '../../packages/sdk/src/index.ts';

// Local API/PostgreSQL validation against a real funded Testnet vault. A queued
// row is deleted in finally; no agent listener or financial signer is started.
const base=process.env.TEST_API_ORIGIN??'http://127.0.0.1:3042';
const databaseUrl=process.env.DATABASE_URL;
if(!databaseUrl)throw new Error('LOCAL_DATABASE_URL_REQUIRED');
const vaultId=process.env.TEST_AGENT_VAULT_ID??'16';
const sql=postgres(databaseUrl,{max:1,prepare:false});
const chain=new BlindSignalClient(deployment);
const vault=await chain.getVault(BigInt(vaultId));
const service=await chain.getService(1n);
const quote=await chain.quote(1n,1000n);
assert.equal(vault.owner,identity('buyer').publicKey());
assert.equal(vault.agent,identity('agent').publicKey());
assert(vault.allowed.includes(1n));
const objective={type:'inventory',vaultId,templateId:1,scopeTag:hex(quote.scope_tag),threshold:'1000',maxPriceAtomic:String(quote.price),maxSteps:3,maxTimeSeconds:300,allowedServiceIds:['1']};
assert.equal(objective.scopeTag,hex(service.scope_tag));
async function login(key){
  const response=await fetch(base+'/v1/auth/challenge',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({address:key.publicKey()})});
  assert.equal(response.status,200);
  const challenge=await response.json();
  const digest=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(challenge.message)])).digest();
  const verified=await fetch(base+'/v1/auth/verify',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({nonce:challenge.nonce,address:key.publicKey(),signature:Buffer.from(key.sign(digest)).toString('base64'),client:'cli'})});
  assert.equal(verified.status,200);
  return (await verified.json()).token;
}
async function request(token,method,path,body){
  const response=await fetch(base+path,{method,headers:{authorization:`Bearer ${token}`,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  return {status:response.status,body:await response.json()};
}
const buyerToken=await login(identity('buyer'));
const agentToken=await login(identity('agent'));
let runId;
const checks=[];
try{
  const path=`/v1/vaults/${vaultId}/agent-runs`;
  assert.equal((await request(agentToken,'POST',path,{objective})).status,403);
  checks.push('agent identity cannot queue owner objective');
  assert.equal((await request(buyerToken,'POST',path,{objective:{...objective,privateAmount:'1'}})).status,400);
  checks.push('unknown or private objective fields rejected');
  const wrongScope=await request(buyerToken,'POST',path,{objective:{...objective,scopeTag:'0'.repeat(64)}});
  assert.equal(wrongScope.status,409);
  assert.equal(wrongScope.body.error.code,'NO_POLICY_COMPLIANT_SERVICE');
  checks.push('wrong scope has no compatible quote');
  const overCap=await request(buyerToken,'POST',path,{objective:{...objective,maxPriceAtomic:String(vault.per_job_max+1n)}});
  assert.equal(overCap.status,409);
  assert.equal(overCap.body.error.code,'AGENT_OBJECTIVE_OUTSIDE_VAULT');
  checks.push('price ceiling cannot widen vault policy');
  const queued=await request(buyerToken,'POST',path,{objective});
  assert.equal(queued.status,200);
  assert.equal(queued.body.state,'QUEUED');
  runId=queued.body.id;
  const listed=await request(buyerToken,'GET',path+'?limit=10');
  assert.equal(listed.status,200,JSON.stringify(listed.body));
  assert.deepEqual(listed.body.data.find(row=>row.id===runId).objective,objective);
  checks.push('owner can queue and read exact typed objective');
  const stopped=await request(buyerToken,'POST',`/v1/agent-runs/${runId}/stop`,{});
  assert.equal(stopped.status,200);
  assert.equal(stopped.body.state,'STOPPED');
  checks.push('owner can stop before signing');
  console.log(JSON.stringify({network:'Stellar Testnet',mode:'local API and PostgreSQL, no financial signer',vaultId,checks,passed:true}));
}finally{
  if(runId)await sql`DELETE FROM agent_runs WHERE id=${runId} AND deployment_id=${deployment.deploymentId}`;
  await sql.end();
}
