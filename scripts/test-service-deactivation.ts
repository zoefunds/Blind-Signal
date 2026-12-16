import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {TransactionBuilder,type Transaction} from '@stellar/stellar-sdk';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {deployment} from './protocol-lib.js';
import {identity,json} from './testnet-lib.mjs';

const path='docs/evidence/service-deactivation.json';
const record:Record<string,any>=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):{};
if(record.passed){console.log(JSON.stringify({reconciled:true,jobId:record.jobId,passed:true}));process.exit(0);}
const save=()=>json(path,record);
const buyer=identity('buyer'),provider=identity('provider');
const signer=(key:any)=>({publicKey:key.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async(xdr:string)=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(key);return tx.toXDR();}});
const buyerClient=new BlindSignalClient(deployment,signer(buyer));
const providerClient=new BlindSignalClient(deployment,signer(provider));
await buyerClient.verifyDeployment();
const id=3n;
const service=await buyerClient.getService(id);
assert.equal(service.provider,provider.publicKey());
if(!record.fundingHash)assert.equal(service.active,true);
let jobId:bigint;
if(record.fundingHash){const tx=await buyerClient.server.getTransaction(record.fundingHash);assert.equal(tx.status,'SUCCESS');jobId=buyerClient.abi.spec.funcResToNative('create_direct_job',tx.returnValue!) as bigint;}
else{const {expiresAt,fee,payout,asOfLedger,...quote}=await buyerClient.quote(id,500n);const created=await buyerClient.mutate<bigint>('create_direct_job',{buyer:buyer.publicKey(),quote},hash=>{record.fundingHash=hash;record.stage='FUNDING_SIGNED_UNRESOLVED';save();});assert.equal(created.status,'SUCCESS');jobId=created.result;}
record.jobId=String(jobId);record.stage='FUNDED';save();
const funded=await buyerClient.getJob(jobId);
assert.equal(funded.status,1);
assert.equal(funded.terms.price,5_000_000n);
let rejection='';
try{
  if(record.deactivateHash){const tx=await buyerClient.server.getTransaction(record.deactivateHash);assert.equal(tx.status,'SUCCESS');}
  else{const result=await providerClient.mutate<void>('set_service_active',{id,active:false},hash=>{record.deactivateHash=hash;record.stage='DEACTIVATION_SIGNED_UNRESOLVED';save();});assert.equal(result.status,'SUCCESS');}
  assert.equal((await buyerClient.getService(id)).active,false);
  const attemptedQuote={service_id:id,snapshot_version:funded.terms.snapshot.data.version,root:funded.terms.snapshot.data.root,scope_tag:funded.terms.scope_tag,template_id:funded.terms.template_id,threshold:funded.terms.threshold,price:funded.terms.price,valid_until:(await buyerClient.ledger()).timestamp+120n};
  try{await buyerClient.buildMutation('create_direct_job',{buyer:buyer.publicKey(),quote:attemptedQuote},buyer.publicKey());}
  catch(cause){rejection=String(cause);}
  assert.match(rejection,/Error\(Contract, #5\)/,'inactive service must reject a new job');
  assert.deepEqual((await buyerClient.getJob(jobId)).terms,funded.terms,'preexisting job terms unchanged');
  record.rejection=rejection;record.oldJobTermsUnchanged=true;record.stage='NEW_JOB_REJECTED';save();
}finally{
  if(!(await buyerClient.getService(id)).active){
    if(record.reactivateHash){const tx=await buyerClient.server.getTransaction(record.reactivateHash);assert.equal(tx.status,'SUCCESS');}
    else{const result=await providerClient.mutate<void>('set_service_active',{id,active:true},hash=>{record.reactivateHash=hash;record.stage='REACTIVATION_SIGNED_UNRESOLVED';save();});assert.equal(result.status,'SUCCESS');}
  }
  assert.equal((await buyerClient.getService(id)).active,true);
  const current=await buyerClient.getJob(jobId);
  if(current.status===1){
    while((await buyerClient.ledger()).timestamp<current.terms.expires_at)await new Promise(resolve=>setTimeout(resolve,2000));
    if(record.refundHash){const tx=await buyerClient.server.getTransaction(record.refundHash);assert.equal(tx.status,'SUCCESS');}
    else{const result=await buyerClient.mutate<void>('refund_job',{id:jobId},hash=>{record.refundHash=hash;record.stage='REFUND_SIGNED_UNRESOLVED';save();});assert.equal(result.status,'SUCCESS');}
  }
  assert.equal((await buyerClient.getJob(jobId)).status,3);
}
assert(rejection.includes('#5'));
assert.deepEqual((await buyerClient.getJob(jobId)).terms,funded.terms);
Object.assign(record,{network:'Stellar Testnet',serviceId:String(id),stage:'REFUNDED',restoredActive:true,passed:true});save();
console.log(JSON.stringify({jobId:String(jobId),fundingHash:record.fundingHash,deactivateHash:record.deactivateHash,reactivateHash:record.reactivateHash,refundHash:record.refundHash,passed:true}));
