import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {Account,Address,Contract,TransactionBuilder,rpc,scValToNative,type Transaction} from '@stellar/stellar-sdk';
import {groth16} from 'snarkjs';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {commitment,encodeProof,fieldBytes,randomField} from '../packages/zk/encoding.mjs';
import {deployment} from './protocol-lib.js';
import {identity,json,openPrivate,sealPrivate,SAC} from './testnet-lib.mjs';

const path='docs/evidence/unauthorized-settlement.json';
const record:Record<string,any>=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):{};
if(record.passed){console.log(JSON.stringify({reconciled:true,jobId:record.jobId,passed:true}));process.exit(0);}
const save=()=>json(path,record);
const buyer=identity('buyer'),provider=identity('provider');
const signer=(key:any)=>({publicKey:key.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async(xdr:string)=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(key);return tx.toXDR();}});
const buyerClient=new BlindSignalClient(deployment,signer(buyer));
const providerClient=new BlindSignalClient(deployment,signer(provider));
await buyerClient.verifyDeployment();
const digest=(value:string)=>createHash('sha256').update(value).digest();
async function confirmed(hash:string){const tx=await buyerClient.server.getTransaction(hash);assert.equal(tx.status,'SUCCESS',`transaction ${hash} must reconcile`);return tx;}
let serviceId:bigint;
if(record.createHash){const tx=await confirmed(record.createHash);serviceId=buyerClient.abi.spec.funcResToNative('create_service',tx.returnValue!) as bigint;}
else{
  const created=await providerClient.mutate<bigint>('create_service',{provider:provider.publicKey(),params:{template_id:1,scope_hash:digest('BlindSignal isolated unauthorized settlement test'),metadata_hash:digest('BlindSignal isolated unauthorized settlement metadata'),thresholds:[1n],price:5_000_000n,max_age:3600n,timeout:120n}},hash=>{record.createHash=hash;record.stage='SERVICE_SIGNED_UNRESOLVED';save();});
  assert.equal(created.status,'SUCCESS');serviceId=created.result;
}
record.serviceId=String(serviceId);save();
const service=await buyerClient.getService(serviceId);
assert.equal(service.provider,provider.publicKey());
const witnessPath='private/unauthorized-snapshot-v1.enc.json';
let witness:any;
if(existsSync(witnessPath))witness=openPrivate(witnessPath);
else{
  witness={values:['1',...Array(15).fill('0')],salt:randomField(),scope_tag:BigInt('0x'+Buffer.from(service.scope_tag).toString('hex')).toString(),snapshot_version:'1',template_id:'1'};
  witness.root=await commitment(witness);sealPrivate(witnessPath,witness);
}
assert.equal(await commitment(witness),witness.root);
if(record.publishHash)await confirmed(record.publishHash);
else{const published=await providerClient.mutate<void>('publish_snapshot',{id:serviceId,params:{version:1n,root:fieldBytes(witness.root),observed_at:(await buyerClient.ledger()).timestamp,provenance_hash:digest('PROVIDER_SELF_ATTESTED_SYNTHETIC_SECURITY_TEST')}},hash=>{record.publishHash=hash;record.stage='SNAPSHOT_SIGNED_UNRESOLVED';save();});assert.equal(published.status,'SUCCESS');}
let jobId:bigint;
if(record.fundingHash){const tx=await confirmed(record.fundingHash);jobId=buyerClient.abi.spec.funcResToNative('create_direct_job',tx.returnValue!) as bigint;}
else{const {expiresAt,fee,payout,asOfLedger,...quote}=await buyerClient.quote(serviceId,1n);const funded=await buyerClient.mutate<bigint>('create_direct_job',{buyer:buyer.publicKey(),quote},hash=>{record.fundingHash=hash;record.stage='FUNDING_SIGNED_UNRESOLVED';save();});assert.equal(funded.status,'SUCCESS');jobId=funded.result;}
record.jobId=String(jobId);record.stage='FUNDED';save();
const job=await buyerClient.getJob(jobId);
assert.equal(job.status,1);
assert.equal(job.terms.provider,provider.publicKey());
const config=await buyerClient.getConfig();
async function balance(address:string){
  const source=await buyerClient.server.getAccount(buyer.publicKey());
  const tx=new TransactionBuilder(new Account(buyer.publicKey(),source.sequenceNumber()),{fee:'1000',networkPassphrase:deployment.networkPassphrase})
    .addOperation(new Contract(SAC).call('balance',Address.fromString(address).toScVal())).setTimeout(180).build();
  const sim=await buyerClient.server.simulateTransaction(tx);assert(rpc.Api.isSimulationSuccess(sim));
  return scValToNative(sim.result.retval) as bigint;
}
async function balances(){return {buyer:await balance(buyer.publicKey()),protocol:await balance(deployment.protocolId),provider:await balance(provider.publicKey()),treasury:await balance(config.treasury)};}
let unauthorizedStatus='';
try{
  const input={...witness,threshold:job.terms.threshold.toString(),job_context:BigInt('0x'+Buffer.from(job.context).toString('hex')).toString()};
  const valid=await groth16.fullProve(input,'circuits/build/threshold_sum_v1_js/threshold_sum_v1.wasm','circuits/build/threshold.zkey');
  const pinnedVK=JSON.parse(readFileSync('circuits/build/verification_key.json','utf8'));
  assert(await groth16.verify(pinnedVK,valid.publicSignals,valid.proof));
  const proof=encodeProof(valid.proof),signals=valid.publicSignals.map(fieldBytes);
  const positive=await providerClient.buildMutation('settle_job',{id:jobId,proof,signals},provider.publicKey());
  assert(positive.transaction.operations.length===1,'valid proof must pass provider simulation');
  const beforeBalances=await balances();
  const beforeAccounting=await buyerClient.getAccounting();
  record.positiveControl=true;record.balanceBefore=beforeBalances;record.accountingBefore=beforeAccounting;save();
  if(record.unauthorizedHash){
    const tx=await buyerClient.server.getTransaction(record.unauthorizedHash);
    assert.equal(tx.status,'FAILED','previous buyer-only settlement must fail');unauthorizedStatus=tx.status;
  }else{
    const built=await buyerClient.buildMutation('settle_job',{id:jobId,proof,signals},buyer.publicKey());
    const auth=(built.transaction.operations[0] as any).auth;
    assert(auth.some((entry:any)=>Address.fromScAddress(entry.credentials.addressV2.address).toString()===provider.publicKey()));
    assert(auth.every((entry:any)=>entry.credentials.addressV2.signature.type==='scvVoid'));
    const transaction=TransactionBuilder.fromXDR(built.transaction.toXDR(),deployment.networkPassphrase) as Transaction;
    transaction.sign(buyer);
    record.unauthorizedHash=Buffer.from(transaction.hash()).toString('hex');record.stage='UNAUTHORIZED_SIGNED_UNRESOLVED';save();
    const sent=await buyerClient.server.sendTransaction(transaction);
    assert.equal(sent.hash,record.unauthorizedHash);
    unauthorizedStatus=sent.status;
    if(unauthorizedStatus==='PENDING')for(let attempt=0;attempt<20;attempt++){
      await new Promise(resolve=>setTimeout(resolve,1000));
      const result=await buyerClient.server.getTransaction(sent.hash);
      if(result.status!=='NOT_FOUND'){unauthorizedStatus=result.status;break;}
    }
  }
  assert.equal(unauthorizedStatus,'FAILED','buyer-only settlement must fail on ledger');
  assert.deepEqual(await balances(),beforeBalances,'USDC balances unchanged by unauthorized settlement');
  assert.deepEqual(await buyerClient.getAccounting(),beforeAccounting,'accounting unchanged by unauthorized settlement');
  assert.deepEqual(await buyerClient.getJob(jobId),job,'funded job unchanged by unauthorized settlement');
  Object.assign(record,{stage:'UNAUTHORIZED_REJECTED',unauthorizedStatus,requiredSigner:provider.publicKey(),balanceAfter:beforeBalances,accountingAfter:beforeAccounting,jobUnchanged:true});save();
}finally{
  const currentService=await buyerClient.getService(serviceId);
  if(currentService.active){
    if(record.deactivateHash)await confirmed(record.deactivateHash);
    else{const result=await providerClient.mutate<void>('set_service_active',{id:serviceId,active:false},hash=>{record.deactivateHash=hash;record.stage='DEACTIVATION_SIGNED_UNRESOLVED';save();});assert.equal(result.status,'SUCCESS');}
  }
  assert.equal((await buyerClient.getService(serviceId)).active,false);
  const currentJob=await buyerClient.getJob(jobId);
  if(currentJob.status===1){
    while((await buyerClient.ledger()).timestamp<currentJob.terms.expires_at)await new Promise(resolve=>setTimeout(resolve,2000));
    if(record.refundHash)await confirmed(record.refundHash);
    else{const result=await buyerClient.mutate<void>('refund_job',{id:jobId},hash=>{record.refundHash=hash;record.stage='REFUND_SIGNED_UNRESOLVED';save();});assert.equal(result.status,'SUCCESS');}
  }
  assert.equal((await buyerClient.getJob(jobId)).status,3);
}
assert.equal(unauthorizedStatus,'FAILED');
const afterRefund=await balances();
assert.equal(afterRefund.buyer-BigInt(record.balanceBefore.buyer),job.terms.price);
assert.equal(BigInt(record.balanceBefore.protocol)-afterRefund.protocol,job.terms.price);
assert.equal(afterRefund.provider,BigInt(record.balanceBefore.provider));
assert.equal(afterRefund.treasury,BigInt(record.balanceBefore.treasury));
Object.assign(record,{network:'Stellar Testnet',stage:'REFUNDED',balanceRefunded:afterRefund,passed:true});save();
console.log(JSON.stringify({serviceId:String(serviceId),jobId:String(jobId),fundingHash:record.fundingHash,unauthorizedHash:record.unauthorizedHash,deactivateHash:record.deactivateHash,refundHash:record.refundHash,passed:true}));
process.exit(0);
