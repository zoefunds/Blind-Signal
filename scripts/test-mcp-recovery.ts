import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {agentPurchase} from '../apps/mcp/src/purchase.js';
import {chain,deployment} from '../apps/api/src/runtime.js';
import {identity} from './testnet-lib.mjs';

const dir='private/mcp-runs';mkdirSync(dir,{recursive:true,mode:0o700});
const agent=identity('agent').publicKey();
const seed=(runId:string,hash:string)=>{
  const path=`${dir}/${runId}.json`,state={runId,vaultId:'2',serviceId:'1',threshold:'500',deploymentId:deployment.deploymentId,status:'SUBMITTED',hash};
  if(existsSync(path))assert.equal(JSON.parse(readFileSync(path,'utf8')).hash,hash);
  else writeFileSync(path,JSON.stringify(state),{mode:0o600,flag:'wx'});
};
const before=await chain.getCounters();
const confirmedHash='b30cc8197bc0a80cf6448d94f0f25853ac79061cd9b24e63d9be0bbeed8bcb7f';
seed('mcp-replay-job10',confirmedHash);
const first=await agentPurchase(chain,{runId:'mcp-replay-job10',vaultId:'2',serviceId:'1',threshold:'500'},agent);
const second=await agentPurchase(chain,{runId:'mcp-replay-job10',vaultId:'2',serviceId:'1',threshold:'500'},agent);
assert.equal(first.status,'SUCCESS');assert.equal(second.status,'SUCCESS');
assert.equal(first.jobId,'10');assert.equal(second.jobId,'10');assert.equal(first.hash,confirmedHash);assert.equal(second.hash,confirmedHash);
await assert.rejects(agentPurchase(chain,{runId:'mcp-replay-job10',vaultId:'2',serviceId:'1',threshold:'1000'},agent),/RUN_ID_BOUND_TO_OTHER_INTENT/);
const unknownHash='0'.repeat(64);seed('mcp-unknown-hash',unknownHash);
const pending=await agentPurchase(chain,{runId:'mcp-unknown-hash',vaultId:'2',serviceId:'1',threshold:'500'},agent);
assert.equal(pending.status,'PENDING');assert.equal(pending.hash,unknownHash);
const after=await chain.getCounters();assert.equal(after.jobs,before.jobs);
console.log(JSON.stringify({network:'Stellar Testnet',confirmedHash,replayedJobId:'10',repeatedCalls:2,unknownHashStatus:'PENDING_RECONCILE_REQUIRED',changedIntent:'REJECTED',jobCountBefore:String(before.jobs),jobCountAfter:String(after.jobs),passed:true},null,2));
