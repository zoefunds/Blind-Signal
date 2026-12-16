import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {Address,TransactionBuilder,type Transaction} from '@stellar/stellar-sdk';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {deployment} from './protocol-lib.js';
import {identity,json} from './testnet-lib.mjs';

const path='docs/evidence/agent-owner-boundary.json';
if(existsSync(path)){
  const prior=JSON.parse(readFileSync(path,'utf8'));
  if(prior.passed){console.log(JSON.stringify({reconciled:true,checks:prior.checks.length,passed:true}));process.exit(0);}
}
const owner=identity('buyer'),agent=identity('agent');
const client=new BlindSignalClient(deployment);
await client.verifyDeployment();
const id=7n;
const before=await client.getVault(id);
assert.equal(before.owner,owner.publicKey());
assert.equal(before.agent,agent.publicKey());
assert(before.available>=1n);
const accountingBefore=await client.getAccounting();
const countersBefore=await client.getCounters();
const mutations=[
  {name:'deposit',method:'deposit_vault' as const,args:{id,value:1n}},
  {name:'withdraw',method:'withdraw_vault' as const,args:{id,value:1n}},
  {name:'revoke',method:'revoke_vault' as const,args:{id}},
];
const checks=[];
for(const item of mutations){
  const built=await client.buildMutation(item.method,item.args,agent.publicKey());
  const auth=(built.transaction.operations[0] as any).auth;
  assert(auth.length>=1,`${item.name}: owner authorization required`);
  assert(auth.some((entry:any)=>Address.fromScAddress(entry.credentials.addressV2.address).toString()===owner.publicKey()),`${item.name}: owner signature required`);
  assert(auth.every((entry:any)=>entry.credentials.addressV2.signature.type==='scvVoid'),`${item.name}: no owner signature attached`);
  const transaction=TransactionBuilder.fromXDR(built.transaction.toXDR(),deployment.networkPassphrase) as Transaction;
  transaction.sign(agent);
  const sent=await client.server.sendTransaction(transaction);
  let status=sent.status;
  if(status==='PENDING'){
    for(let attempt=0;attempt<15;attempt++){
      await new Promise(resolve=>setTimeout(resolve,1000));
      const result=await client.server.getTransaction(sent.hash);
      if(result.status!=='NOT_FOUND'){status=result.status;break;}
    }
  }
  assert.equal(status,'FAILED',`${item.name}: agent-only signature must fail on ledger`);
  checks.push({name:item.name,transactionHash:sent.hash,status,requiredSigner:owner.publicKey()});
}
assert.deepEqual(await client.getVault(id),before);
assert.deepEqual(await client.getAccounting(),accountingBefore);
assert.deepEqual(await client.getCounters(),countersBefore);
const evidence={network:'Stellar Testnet',vaultId:String(id),owner:owner.publicKey(),agent:agent.publicKey(),checks,vaultUnchanged:true,accountingUnchanged:true,countersUnchanged:true,passed:true};
json(path,evidence);
console.log(JSON.stringify(evidence));
