import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {TransactionBuilder,type Transaction} from '@stellar/stellar-sdk';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {fieldBytes} from '../packages/zk/encoding.mjs';
import {deployment} from './protocol-lib.js';
import {identity,json} from './testnet-lib.mjs';

const path='docs/evidence/snapshot-rules.json';
const provider=identity('provider'),buyer=identity('buyer');
const client=new BlindSignalClient(deployment);
const signer={publicKey:provider.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async(xdr:string)=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(provider);return tx.toXDR();}};
const providerClient=new BlindSignalClient(deployment,signer);
const record:Record<string,any>=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):{};
if(record.passed){console.log(JSON.stringify({reconciled:true,serviceId:record.staleServiceId,passed:true}));process.exit(0);}
const save=()=>json(path,record);
await client.verifyDeployment();
const id=1n;
const before=await client.getService(id);
const snapshot=await client.getSnapshot(id,before.latest);
const counters=await client.getCounters();
const now=(await client.ledger()).timestamp;
const provenance_hash=createHash('sha256').update('BlindSignal snapshot rules test').digest();
const params=(version:bigint,observed_at:bigint)=>({version,root:snapshot.data.root,observed_at,provenance_hash});
const cases=[
  {name:'duplicate-version',params:params(before.latest,now),expected:3},
  {name:'skipped-version',params:params(before.latest+2n,now),expected:3},
  {name:'future-observation',params:params(before.latest+1n,now+3600n),expected:3},
  {name:'zero-observation',params:params(before.latest+1n,0n),expected:3},
];
const checks=[];
for(const item of cases){
  let error='';
  try{await client.buildMutation('publish_snapshot',{id,params:item.params},provider.publicKey());}
  catch(cause){error=String(cause);}
  assert(error.includes(`#${item.expected}`),`${item.name}: expected Invalid #${item.expected}, got ${error}`);
  checks.push({name:item.name,rejected:true,error});
}
const valid=await client.buildMutation('publish_snapshot',{id,params:params(before.latest+1n,now)},provider.publicKey());
assert(valid.transaction.operations.length===1);
checks.push({name:'next-version-positive-control',acceptedBySimulation:true});

// A declared old observation may be registered, but must be rejected at purchase.
// Use a dedicated service so the public demo listings remain available.
async function confirmed(hash:string){const tx=await client.server.getTransaction(hash);assert.equal(tx.status,'SUCCESS',`transaction ${hash} must confirm`);return tx;}
const digest=(value:string)=>createHash('sha256').update(value).digest();
let staleServiceId:bigint;
if(record.createHash){const tx=await confirmed(record.createHash);staleServiceId=client.abi.spec.funcResToNative('create_service',tx.returnValue!) as bigint;}
else{
  const created=await providerClient.mutate<bigint>('create_service',{provider:provider.publicKey(),params:{template_id:1,scope_hash:digest('BlindSignal isolated stale-age test'),metadata_hash:digest('Inactive isolated stale-age test service'),thresholds:[1n],price:5_000_000n,max_age:30n,timeout:30n}},hash=>{record.createHash=hash;save();});
  assert.equal(created.status,'SUCCESS');staleServiceId=created.result;
}
record.staleServiceId=String(staleServiceId);save();
const isolated=await client.getService(staleServiceId);
const oldAt=(await client.ledger()).timestamp-120n;
assert(oldAt>0n);
const root=fieldBytes('1');
if(record.publishHash)await confirmed(record.publishHash);
else{
  const published=await providerClient.mutate<void>('publish_snapshot',{id:staleServiceId,params:{version:1n,root,observed_at:oldAt,provenance_hash:digest('PROVIDER_SELF_ATTESTED_STALE_TEST')}},hash=>{record.publishHash=hash;save();});
  assert.equal(published.status,'SUCCESS');
}
const registered=await client.getSnapshot(staleServiceId,1n);
assert((await client.ledger()).timestamp-registered.data.observed_at>isolated.terms.max_age);
const staleQuote={service_id:staleServiceId,snapshot_version:1n,root:registered.data.root,scope_tag:isolated.scope_tag,template_id:1,threshold:1n,price:isolated.terms.price,valid_until:(await client.ledger()).timestamp+60n};
let staleError='';
try{await client.buildMutation('create_direct_job',{buyer:buyer.publicKey(),quote:staleQuote},buyer.publicKey());}
catch(cause){staleError=String(cause);}
assert.match(staleError,/Error\(Contract, #7\)/,'expected SnapshotOld #7');
checks.push({name:'stale-observation-purchase',rejected:true,error:staleError});
if(record.deactivateHash)await confirmed(record.deactivateHash);
else{
  const deactivated=await providerClient.mutate<void>('set_service_active',{id:staleServiceId,active:false},hash=>{record.deactivateHash=hash;save();});
  assert.equal(deactivated.status,'SUCCESS');
}
assert.equal((await client.getService(staleServiceId)).active,false);
assert.deepEqual(await client.getService(id),before);
assert.deepEqual(await client.getSnapshot(id,before.latest),snapshot);
const afterCounters=await client.getCounters();
assert.equal(afterCounters.services,counters.services+1n);
assert.equal(afterCounters.jobs,counters.jobs);
assert.equal(afterCounters.vaults,counters.vaults);
let nextVersionExists=true;
try{await client.getSnapshot(id,before.latest+1n);}catch(cause){assert.match(String(cause),/Contract, #1/);nextVersionExists=false;}
assert.equal(nextVersionExists,false);
Object.assign(record,{network:'Stellar Testnet',serviceId:String(id),latestVersion:String(before.latest),maxAgeSeconds:String(before.terms.max_age),staleObservedAt:String(registered.data.observed_at),staleServiceMaxAgeSeconds:String(isolated.terms.max_age),checks,serviceUnchanged:true,nextVersionAbsent:true,isolatedServiceDeactivated:true,passed:true});
save();
console.log(JSON.stringify(record));
