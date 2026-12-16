import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {TransactionBuilder,type Transaction} from '@stellar/stellar-sdk';
import {agentPurchase} from '../apps/mcp/src/purchase.js';
import {BlindSignalClient} from '../packages/sdk/src/index.js';
import {identity,json} from './testnet-lib.mjs';
import {deployment} from './protocol-lib.js';

const vaultEvidence=JSON.parse(readFileSync('docs/evidence/mcp-timeout-vault-smoke.json','utf8'));
const agent=identity('agent');
const client=new BlindSignalClient(deployment,{publicKey:agent.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async xdr=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(agent);return tx.toXDR();}});
const intent={runId:'mcp-post-broadcast-timeout',vaultId:vaultEvidence.vaultId,serviceId:'1',threshold:'500'};
const statePath=`private/mcp-runs/${intent.runId}.json`,evidencePath='docs/evidence/mcp-ambiguous-smoke.json';
const before=await client.getCounters();
const prior=existsSync(evidencePath)?JSON.parse(readFileSync(evidencePath,'utf8')):null;
let accepted=false,broadcasts=0;
const originalSend=client.server.sendTransaction.bind(client.server);
if(!existsSync(statePath)){
  (client.server as any).sendTransaction=async(tx:Transaction)=>{broadcasts++;const sent=await originalSend(tx);accepted=sent.status==='PENDING';if(!accepted)throw new Error(`RPC_REJECTED:${sent.status}`);throw new Error('INJECTED_RESPONSE_TIMEOUT_AFTER_RPC_ACCEPTANCE');};
  const pending=await agentPurchase(client,intent,agent.publicKey());
  assert.equal(pending.status,'PENDING');assert.equal(broadcasts,1);assert(accepted);
  json(evidencePath,{network:'Stellar Testnet',deploymentId:deployment.deploymentId,vaultId:intent.vaultId,runId:intent.runId,signedHash:pending.hash,rpcAccepted:true,injectedPostBroadcastTimeout:true,initialBroadcasts:1,jobCountBefore:String(before.jobs),reconciliation:'PENDING'});
}
(client.server as any).sendTransaction=async()=>{throw new Error('DUPLICATE_BROADCAST_FORBIDDEN');};
let recovered;
for(let attempt=0;attempt<20;attempt++){
  recovered=await agentPurchase(client,intent,agent.publicKey());
  if(recovered.status==='SUCCESS')break;
  await new Promise(resolve=>setTimeout(resolve,3000));
}
if(!recovered||recovered.status!=='SUCCESS')throw new Error('ORIGINAL_HASH_RECONCILIATION_PENDING');
const repeat=await agentPurchase(client,intent,agent.publicKey());
assert.equal(repeat.status,'SUCCESS');assert.equal(repeat.hash,recovered.hash);assert.equal(repeat.jobId,recovered.jobId);
const concurrent=await Promise.allSettled([agentPurchase(client,intent,agent.publicKey()),agentPurchase(client,intent,agent.publicKey())]);
assert.equal(concurrent.filter(result=>result.status==='fulfilled').length,1);
assert.equal(concurrent.filter(result=>result.status==='rejected'&&String(result.reason).includes('EEXIST')).length,1);
const after=await client.getCounters();
assert.equal(after.jobs,prior?before.jobs:before.jobs+1n);
const previous=JSON.parse(readFileSync(evidencePath,'utf8'));
json(evidencePath,{...previous,signedHash:recovered.hash,jobId:recovered.jobId,reconciliation:'SUCCESS',repeatedCallSameHash:true,concurrentSameRun:{reconciled:1,lockDenied:1},recoveryBroadcasts:0,jobCountAfter:previous.jobCountAfter??String(after.jobs),passed:true});
console.log(JSON.stringify({jobId:recovered.jobId,hash:recovered.hash,rpcAccepted:prior?previous.rpcAccepted:accepted,recoveryBroadcasts:0,jobCountBefore:String(before.jobs),jobCountAfter:String(after.jobs),concurrentSameRun:{reconciled:1,lockDenied:1},passed:true}));
