import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {identity} from '../../scripts/testnet-lib.mjs';

const base=process.env.TEST_API_ORIGIN??'https://blind-signal-api.vercel.app';
const buyer=identity('buyer'),agent=identity('agent');
async function login(key){
 const challengeResponse=await fetch(base+'/v1/auth/challenge',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({address:key.publicKey()})});assert.equal(challengeResponse.status,200);
 const challenge=await challengeResponse.json();
 const hash=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(challenge.message)])).digest();
 const signature=Buffer.from(key.sign(hash)).toString('base64');
 const response=await fetch(base+'/v1/auth/verify',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({nonce:challenge.nonce,address:key.publicKey(),signature,client:'cli'})});assert.equal(response.status,200);
 return (await response.json()).token;
}
async function request(token,method,path,body){
 const response=await fetch(base+path,{method,headers:{authorization:`Bearer ${token}`,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 return {status:response.status,body:await response.json()};
}
const evidence=JSON.parse(readFileSync('docs/evidence/typed-agent-run-2026-12-20.json','utf8'));
const owner=await login(buyer),other=await login(agent),vault=evidence.vaultId;
const list=await request(owner,'GET',`/v1/vaults/${vault}/agent-runs`);
assert.equal(list.status,200);
const completed=list.body.data.find(run=>run.id===evidence.runId);
assert(completed);assert.equal(completed.state,'COMPLETED');
assert.equal(completed.objective.threshold,evidence.objective.threshold);
assert.equal((await request(other,'GET',`/v1/vaults/${vault}/agent-runs`)).status,403);
const control=await request(other,'GET',`/v1/agent-runs/${evidence.runId}/control`);
assert.equal(control.status,200);assert.equal(control.body.state,'COMPLETED');
assert.equal((await request(owner,'GET',`/v1/agent-runs/${evidence.runId}/control`)).status,403);
const denied=await request(owner,'POST',`/v1/vaults/${vault}/agent-runs`,{objective:evidence.objective});
assert.equal(denied.status,409);assert(['VAULT_GROSS_CAP_EXHAUSTED','VAULT_POLICY_INACTIVE'].includes(denied.body.error.code));
console.log(JSON.stringify({base,vault,runId:evidence.runId,ownerListStatus:list.status,completedRunState:completed.state,agentListStatus:403,agentControlStatus:control.status,ownerControlStatus:403,spentVaultQueueStatus:denied.status,spentVaultQueueCode:denied.body.error.code,noTransactionSigning:true,passed:true}));
