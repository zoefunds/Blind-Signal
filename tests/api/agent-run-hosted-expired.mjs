import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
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
const owner=await login(buyer),other=await login(agent),vault='10';
const list=await request(owner,'GET',`/v1/vaults/${vault}/agent-runs`);
assert.equal(list.status,200);assert.deepEqual(list.body.data,[]);
assert.equal((await request(other,'GET',`/v1/vaults/${vault}/agent-runs`)).status,403);
const denied=await request(owner,'POST',`/v1/vaults/${vault}/agent-runs`,{objective:'inventory'});
assert.equal(denied.status,409);assert.equal(denied.body.error.code,'VAULT_POLICY_INACTIVE');
const exhausted=await request(owner,'POST','/v1/vaults/11/agent-runs',{objective:'inventory'});
assert.equal(exhausted.status,409);assert.equal(exhausted.body.error.code,'VAULT_GROSS_CAP_EXHAUSTED');
console.log(JSON.stringify({base,vault,ownerListStatus:list.status,agentListStatus:403,expiredQueueStatus:denied.status,expiredQueueCode:denied.body.error.code,exhaustedVaultId:'11',exhaustedQueueStatus:exhausted.status,exhaustedQueueCode:exhausted.body.error.code,noTransactionSigning:true,passed:true}));
