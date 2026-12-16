import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {TransactionBuilder,type Transaction} from '@stellar/stellar-sdk';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {commitment,fieldBytes,randomField} from '../packages/zk/encoding.mjs';
import {deployment} from './protocol-lib.js';
import {identity,json,openPrivate,sealPrivate} from './testnet-lib.mjs';

const path='docs/evidence/quote-immutability.json';
const record:Record<string,any>=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):{};
if(record.passed){console.log(JSON.stringify({reconciled:true,jobId:record.jobId,passed:true}));process.exit(0);}
const save=()=>json(path,record);
const buyer=identity('buyer'),provider=identity('provider');
const asSigner=(key:any)=>({publicKey:key.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async(xdr:string)=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(key);return tx.toXDR();}});
const buyerClient=new BlindSignalClient(deployment,asSigner(buyer));
const providerClient=new BlindSignalClient(deployment,asSigner(provider));
await buyerClient.verifyDeployment();
const id=3n;
const before=await buyerClient.getService(id);
assert.equal(before.provider,provider.publicKey());
const originalPrice=record.originalPrice?BigInt(record.originalPrice):before.terms.price;
assert.equal(originalPrice,5_000_000n,'timeout service must start at its documented 0.50 USDC price');
record.originalPrice=String(originalPrice);
let jobId:bigint;
if(record.fundingHash){
  const tx=await buyerClient.server.getTransaction(record.fundingHash);
  assert.equal(tx.status,'SUCCESS','funding hash must reconcile before retry');
  jobId=buyerClient.abi.spec.funcResToNative('create_direct_job',tx.returnValue!) as bigint;
}else{
  const {expiresAt,fee,payout,asOfLedger,...quote}=await buyerClient.quote(id,500n);
  const funded=await buyerClient.mutate<bigint>('create_direct_job',{buyer:buyer.publicKey(),quote},hash=>{record.fundingHash=hash;record.stage='FUNDING_SIGNED_UNRESOLVED';save();});
  assert.equal(funded.status,'SUCCESS');jobId=funded.result;
}
record.jobId=String(jobId);record.stage='FUNDED';save();
const fundedJob=await buyerClient.getJob(jobId);
assert.equal(fundedJob.terms.price,originalPrice);
assert.equal(fundedJob.terms.service_id,id);
assert.equal(fundedJob.terms.provider,provider.publicKey());
const immutableTerms=fundedJob.terms;
const oldQuote={service_id:id,snapshot_version:immutableTerms.snapshot.data.version,root:immutableTerms.snapshot.data.root,scope_tag:immutableTerms.scope_tag,template_id:immutableTerms.template_id,threshold:immutableTerms.threshold,price:immutableTerms.price,valid_until:(await buyerClient.ledger()).timestamp+120n};
const increasedPrice=originalPrice+1n;
let priceRejection='',snapshotRejection='';
try{
  if(record.priceHash){const tx=await buyerClient.server.getTransaction(record.priceHash);assert.equal(tx.status,'SUCCESS');}
  else{
    const changed=await providerClient.mutate<void>('update_service_price',{id,price:increasedPrice},hash=>{record.priceHash=hash;record.stage='PRICE_SIGNED_UNRESOLVED';save();});
    assert.equal(changed.status,'SUCCESS');
  }
  assert.equal((await buyerClient.getService(id)).terms.price,increasedPrice);
  try{await buyerClient.buildMutation('create_direct_job',{buyer:buyer.publicKey(),quote:{...oldQuote,valid_until:(await buyerClient.ledger()).timestamp+120n}},buyer.publicKey());}
  catch(cause){priceRejection=String(cause);}
  assert.match(priceRejection,/Error\(Contract, #6\)/,'old price quote must fail as stale');
  const {expiresAt,fee,payout,asOfLedger,...priceQuote}=await buyerClient.quote(id,500n);
  assert.equal(priceQuote.price,increasedPrice);
  const latestBefore=(await buyerClient.getService(id)).latest;
  const nextVersion=latestBefore+1n;
  const nextPath=`private/timeout-snapshot-v${nextVersion}.enc.json`;
  let next:any;
  if(existsSync(nextPath))next=openPrivate(nextPath);
  else{
    const oldPath=`private/timeout-snapshot-v${latestBefore}.enc.json`;
    const old=openPrivate(existsSync(oldPath)?oldPath:'private/timeout-snapshot.enc.json');
    assert.equal(old.snapshot_version,String(latestBefore));
    next={values:old.values,salt:randomField(),scope_tag:BigInt('0x'+Buffer.from(before.scope_tag).toString('hex')).toString(),snapshot_version:String(nextVersion),template_id:String(before.terms.template_id)};
    next.root=await commitment(next);
    sealPrivate(nextPath,next);
  }
  assert.equal(next.snapshot_version,String(nextVersion));
  const root=await commitment(next);
  assert.equal(root,next.root);
  if(record.snapshotHash){const tx=await buyerClient.server.getTransaction(record.snapshotHash);assert.equal(tx.status,'SUCCESS');}
  else{
    const published=await providerClient.mutate<void>('publish_snapshot',{id,params:{version:nextVersion,root:fieldBytes(root),observed_at:(await buyerClient.ledger()).timestamp,provenance_hash:createHash('sha256').update('PROVIDER_SELF_ATTESTED_SYNTHETIC').digest()}},hash=>{record.snapshotHash=hash;record.stage='SNAPSHOT_SIGNED_UNRESOLVED';save();});
    assert.equal(published.status,'SUCCESS');
  }
  assert.equal((await buyerClient.getService(id)).latest,nextVersion);
  try{await buyerClient.buildMutation('create_direct_job',{buyer:buyer.publicKey(),quote:{...priceQuote,valid_until:(await buyerClient.ledger()).timestamp+120n}},buyer.publicKey());}
  catch(cause){snapshotRejection=String(cause);}
  assert.match(snapshotRejection,/Error\(Contract, #6\)/,'old snapshot quote must fail as stale');
  const freshQuote=await buyerClient.quote(id,500n);
  assert.equal(freshQuote.price,increasedPrice);
  assert.equal(freshQuote.snapshot_version,nextVersion);
  assert.equal(Buffer.from(freshQuote.root).toString('hex'),Buffer.from(fieldBytes(root)).toString('hex'));
  assert.deepEqual((await buyerClient.getJob(jobId)).terms,immutableTerms,'funded job terms must be immutable');
  Object.assign(record,{stage:'OLD_QUOTES_REJECTED',priceRejection,snapshotRejection,oldSnapshotVersion:String(immutableTerms.snapshot.data.version),newSnapshotVersion:String(nextVersion),oldPrice:String(originalPrice),newPrice:String(increasedPrice),oldRoot:Buffer.from(immutableTerms.snapshot.data.root).toString('hex'),newRoot:Buffer.from(fieldBytes(root)).toString('hex'),jobTermsUnchanged:true});save();
}finally{
  const current=await buyerClient.getService(id);
  if(current.terms.price!==originalPrice){
    if(record.restoreHash){const tx=await buyerClient.server.getTransaction(record.restoreHash);assert.equal(tx.status,'SUCCESS');}
    else{const restored=await providerClient.mutate<void>('update_service_price',{id,price:originalPrice},hash=>{record.restoreHash=hash;record.stage='PRICE_RESTORE_SIGNED_UNRESOLVED';save();});assert.equal(restored.status,'SUCCESS');}
  }
  assert.equal((await buyerClient.getService(id)).terms.price,originalPrice);
  const currentJob=await buyerClient.getJob(jobId);
  if(currentJob.status===1){
    while((await buyerClient.ledger()).timestamp<currentJob.terms.expires_at)await new Promise(resolve=>setTimeout(resolve,2000));
    if(record.refundHash){const tx=await buyerClient.server.getTransaction(record.refundHash);assert.equal(tx.status,'SUCCESS');}
    else{const refunded=await buyerClient.mutate<void>('refund_job',{id:jobId},hash=>{record.refundHash=hash;record.stage='REFUND_SIGNED_UNRESOLVED';save();});assert.equal(refunded.status,'SUCCESS');}
  }
  assert.equal((await buyerClient.getJob(jobId)).status,3,'original funded job must be refunded');
}
assert(priceRejection&&snapshotRejection,'both old quotes must be rejected');
assert.deepEqual((await buyerClient.getJob(jobId)).terms,immutableTerms);
Object.assign(record,{network:'Stellar Testnet',stage:'REFUNDED',passed:true});save();
console.log(JSON.stringify({jobId:String(jobId),fundingHash:record.fundingHash,priceHash:record.priceHash,snapshotHash:record.snapshotHash,restoreHash:record.restoreHash,refundHash:record.refundHash,passed:true}));
