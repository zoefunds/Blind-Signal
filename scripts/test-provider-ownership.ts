import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {Address,TransactionBuilder,type Transaction} from '@stellar/stellar-sdk';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {deployment} from './protocol-lib.js';
import {identity,json} from './testnet-lib.mjs';

const path='docs/evidence/provider-ownership.json';
if(existsSync(path)){
  const prior=JSON.parse(readFileSync(path,'utf8'));
  if(prior.passed){console.log(JSON.stringify({reconciled:true,checks:prior.checks.length,passed:true}));process.exit(0);}
}
const provider=identity('provider');
const nonowner=identity('buyer');
assert.notEqual(provider.publicKey(),nonowner.publicKey());
const client=new BlindSignalClient(deployment);
await client.verifyDeployment();
const id=1n;
const beforeProvider=await client.read('get_provider',{address:provider.publicKey()});
const beforeService=await client.getService(id);
const beforeSnapshot=await client.getSnapshot(id,beforeService.latest);
const beforeCounters=await client.getCounters();
const now=(await client.ledger()).timestamp;
const digest=(value:string)=>createHash('sha256').update(value).digest();
const mutations=[
  {name:'update-provider',method:'update_provider' as const,args:{provider:provider.publicKey(),metadata_hash:digest('unauthorized provider metadata'),active:false}},
  {name:'update-service-price',method:'update_service_price' as const,args:{id,price:beforeService.terms.price+1n}},
  {name:'deactivate-service',method:'set_service_active' as const,args:{id,active:false}},
  {name:'publish-snapshot',method:'publish_snapshot' as const,args:{id,params:{version:beforeService.latest+1n,root:beforeSnapshot.data.root,observed_at:now,provenance_hash:digest('unauthorized snapshot')}}},
];
const checks=[];
for(const item of mutations){
  const built=await client.buildMutation(item.method,item.args,nonowner.publicKey());
  const auth=(built.transaction.operations[0] as any).auth;
  assert.equal(auth.length,1,`${item.name}: one provider authorization required`);
  assert.equal(Address.fromScAddress(auth[0].credentials.addressV2.address).toString(),provider.publicKey());
  assert.equal(auth[0].credentials.addressV2.signature.type,'scvVoid',`${item.name}: provider signature absent`);
  const transaction=TransactionBuilder.fromXDR(built.transaction.toXDR(),deployment.networkPassphrase) as Transaction;
  transaction.sign(nonowner);
  const sent=await client.server.sendTransaction(transaction);
  let status=sent.status;
  if(status==='PENDING'){
    for(let i=0;i<15;i++){
      await new Promise(resolve=>setTimeout(resolve,1000));
      const result=await client.server.getTransaction(sent.hash);
      if(result.status!=='NOT_FOUND'){status=result.status;break;}
    }
  }
  assert.notEqual(status,'SUCCESS',`${item.name}: nonowner transaction must fail`);
  assert.notEqual(status,'PENDING',`${item.name}: unresolved transaction`);
  checks.push({name:item.name,rejected:true,transactionHash:sent.hash,status,requiredSigner:provider.publicKey()});
}
assert.deepEqual(await client.read('get_provider',{address:provider.publicKey()}),beforeProvider);
assert.deepEqual(await client.getService(id),beforeService);
assert.deepEqual(await client.getSnapshot(id,beforeService.latest),beforeSnapshot);
assert.deepEqual(await client.getCounters(),beforeCounters);
const evidence={network:'Stellar Testnet',serviceId:String(id),provider:provider.publicKey(),nonowner:nonowner.publicKey(),checks,providerUnchanged:true,serviceUnchanged:true,snapshotUnchanged:true,countersUnchanged:true,passed:true};
json(path,evidence);
console.log(JSON.stringify(evidence));
