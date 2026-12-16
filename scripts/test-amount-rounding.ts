import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {Account,Address,Contract,TransactionBuilder,rpc,scValToNative,type Transaction} from '@stellar/stellar-sdk';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {commitment,fieldBytes,randomField} from '../packages/zk/encoding.mjs';
import {deployment} from './protocol-lib.js';
import {identity,json,openPrivate,sealPrivate,SAC} from './testnet-lib.mjs';

const path='docs/evidence/amount-rounding.json';
const record:Record<string,any>=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):{};
if(record.passed){console.log(JSON.stringify({reconciled:true,serviceId:record.serviceId,jobs:record.jobs.length,passed:true}));process.exit(0);}
const save=()=>json(path,record);
const buyer=identity('buyer'),provider=identity('provider');
const signer=(key:any)=>({publicKey:key.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async(xdr:string)=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(key);return tx.toXDR();}});
const buyerClient=new BlindSignalClient(deployment,signer(buyer));
const providerClient=new BlindSignalClient(deployment,signer(provider));
await buyerClient.verifyDeployment();
const digest=(value:string)=>createHash('sha256').update(value).digest();
const MAX=1_000_000_000_000_000n;
const baselineService=await buyerClient.getService(3n);
const baselineVault=await buyerClient.getVault(7n);
const baselineAccounting=await buyerClient.getAccounting();
const baselineCounters=await buyerClient.getCounters();
const invalid=[];
for(const value of [0n,-1n,MAX+1n]){
  for(const item of [
    {name:'service-price',method:'update_service_price' as const,args:{id:3n,price:value},source:provider.publicKey()},
    {name:'vault-deposit',method:'deposit_vault' as const,args:{id:7n,value},source:buyer.publicKey()},
    {name:'vault-withdraw',method:'withdraw_vault' as const,args:{id:7n,value},source:buyer.publicKey()},
  ]){
    let error='';
    try{await buyerClient.buildMutation(item.method,item.args,item.source);}catch(cause){error=String(cause);}
    assert.match(error,/Error\(Contract, #3\)/,`${item.name} ${value}: Invalid #3`);
    invalid.push({name:item.name,value:String(value),error});
  }
}
assert.deepEqual(await buyerClient.getService(3n),baselineService);
assert.deepEqual(await buyerClient.getVault(7n),baselineVault);
assert.deepEqual(await buyerClient.getAccounting(),baselineAccounting);
assert.deepEqual(await buyerClient.getCounters(),baselineCounters);
record.invalid=invalid;record.boundsStateUnchanged=true;save();

async function confirmed(hash:string){const tx=await buyerClient.server.getTransaction(hash);assert.equal(tx.status,'SUCCESS',`transaction ${hash} must reconcile`);return tx;}
const serviceParams={template_id:1,scope_hash:digest('BlindSignal isolated integer rounding service'),metadata_hash:digest('BlindSignal isolated integer rounding service metadata'),thresholds:[1n],price:1n,max_age:3600n,timeout:30n};
let serviceId:bigint;
if(record.createHash){const tx=await confirmed(record.createHash);serviceId=buyerClient.abi.spec.funcResToNative('create_service',tx.returnValue!) as bigint;}
else{const created=await providerClient.mutate<bigint>('create_service',{provider:provider.publicKey(),params:serviceParams},hash=>{record.createHash=hash;record.stage='SERVICE_SIGNED_UNRESOLVED';save();});assert.equal(created.status,'SUCCESS');serviceId=created.result;}
record.serviceId=String(serviceId);save();
const service=await buyerClient.getService(serviceId);
assert.equal(service.provider,provider.publicKey());
const witnessPath='private/rounding-snapshot-v1.enc.json';
let witness:any;
if(existsSync(witnessPath))witness=openPrivate(witnessPath);
else{
  witness={values:['1',...Array(15).fill('0')],salt:randomField(),scope_tag:BigInt('0x'+Buffer.from(service.scope_tag).toString('hex')).toString(),snapshot_version:'1',template_id:'1'};
  witness.root=await commitment(witness);
  sealPrivate(witnessPath,witness);
}
assert.equal(witness.scope_tag,BigInt('0x'+Buffer.from(service.scope_tag).toString('hex')).toString());
assert.equal(await commitment(witness),witness.root);
if(record.publishHash)await confirmed(record.publishHash);
else{const published=await providerClient.mutate<void>('publish_snapshot',{id:serviceId,params:{version:1n,root:fieldBytes(witness.root),observed_at:(await buyerClient.ledger()).timestamp,provenance_hash:digest('PROVIDER_SELF_ATTESTED_SYNTHETIC_ROUNDING')}},hash=>{record.publishHash=hash;record.stage='SNAPSHOT_SIGNED_UNRESOLVED';save();});assert.equal(published.status,'SUCCESS');}
assert.equal((await buyerClient.getService(serviceId)).latest,1n);

async function balance(address:string){
  const source=await buyerClient.server.getAccount(buyer.publicKey());
  const tx=new TransactionBuilder(new Account(buyer.publicKey(),source.sequenceNumber()),{fee:'1000',networkPassphrase:deployment.networkPassphrase})
    .addOperation(new Contract(SAC).call('balance',Address.fromString(address).toScVal())).setTimeout(180).build();
  const sim=await buyerClient.server.simulateTransaction(tx);
  assert(rpc.Api.isSimulationSuccess(sim));
  return scValToNative(sim.result.retval) as bigint;
}
async function balances(){return {buyer:await balance(buyer.publicKey()),protocol:await balance(deployment.protocolId),provider:await balance(provider.publicKey())};}
const prices=[1n,49n,50n,99n,100n];
record.jobs??=[];record.priceHashes??=[];
const beforeBalances=record.balanceBefore?Object.fromEntries(Object.entries(record.balanceBefore).map(([k,v])=>[k,BigInt(v as string)])):await balances();
const beforeAccounting=record.accountingBefore?{available:BigInt(record.accountingBefore.available),pending:BigInt(record.accountingBefore.pending)}:await buyerClient.getAccounting();
record.balanceBefore=beforeBalances;record.accountingBefore=beforeAccounting;save();
for(let index=0;index<prices.length;index++){
  const price=prices[index];
  if((await buyerClient.getService(serviceId)).terms.price!==price){
    if(record.priceHashes[index])await confirmed(record.priceHashes[index]);
    else{const updated=await providerClient.mutate<void>('update_service_price',{id:serviceId,price},hash=>{record.priceHashes[index]=hash;record.stage=`PRICE_${index}_SIGNED_UNRESOLVED`;save();});assert.equal(updated.status,'SUCCESS');}
  }
  assert.equal((await buyerClient.getService(serviceId)).terms.price,price);
  let jobId:bigint;
  if(record.jobs[index]?.fundingHash){const tx=await confirmed(record.jobs[index].fundingHash);jobId=buyerClient.abi.spec.funcResToNative('create_direct_job',tx.returnValue!) as bigint;}
  else{
    const {expiresAt,fee,payout,asOfLedger,...quote}=await buyerClient.quote(serviceId,1n);
    const created=await buyerClient.mutate<bigint>('create_direct_job',{buyer:buyer.publicKey(),quote},hash=>{record.jobs[index]={price:String(price),fundingHash:hash,stage:'FUNDING_SIGNED_UNRESOLVED'};save();});
    assert.equal(created.status,'SUCCESS');jobId=created.result;
  }
  const job=await buyerClient.getJob(jobId);
  const expectedFee=price*200n/10000n;
  assert.equal(job.terms.price,price);
  assert.equal(job.terms.fee,expectedFee);
  assert.equal(job.terms.payout,price-expectedFee);
  assert.equal(job.status,1);
  record.jobs[index]={...record.jobs[index],jobId:String(jobId),fee:String(expectedFee),payout:String(price-expectedFee),expiresAt:String(job.terms.expires_at),stage:'FUNDED'};save();
}
const total=prices.reduce((sum,price)=>sum+price,0n);
const fundedBalances=await balances();
const fundedAccounting=await buyerClient.getAccounting();
assert.equal(beforeBalances.buyer-fundedBalances.buyer,total);
assert.equal(fundedBalances.protocol-beforeBalances.protocol,total);
assert.equal(fundedBalances.provider,beforeBalances.provider);
assert.equal(fundedAccounting.pending-beforeAccounting.pending,total);
assert.equal(fundedAccounting.available,beforeAccounting.available);
record.balanceFunded=fundedBalances;record.accountingFunded=fundedAccounting;save();

if(record.deactivateHash)await confirmed(record.deactivateHash);
else{const deactivated=await providerClient.mutate<void>('set_service_active',{id:serviceId,active:false},hash=>{record.deactivateHash=hash;record.stage='DEACTIVATION_SIGNED_UNRESOLVED';save();});assert.equal(deactivated.status,'SUCCESS');}
assert.equal((await buyerClient.getService(serviceId)).active,false);
for(let index=0;index<prices.length;index++){
  const item=record.jobs[index];
  const jobId=BigInt(item.jobId);
  const current=await buyerClient.getJob(jobId);
  if(current.status===1){
    while((await buyerClient.ledger()).timestamp<current.terms.expires_at)await new Promise(resolve=>setTimeout(resolve,2000));
    if(item.refundHash)await confirmed(item.refundHash);
    else{const result=await buyerClient.mutate<void>('refund_job',{id:jobId},hash=>{item.refundHash=hash;item.stage='REFUND_SIGNED_UNRESOLVED';save();});assert.equal(result.status,'SUCCESS');}
  }
  assert.equal((await buyerClient.getJob(jobId)).status,3);
  item.stage='REFUNDED';save();
}
const refundBalances=await balances();
const refundAccounting=await buyerClient.getAccounting();
assert.deepEqual(refundBalances,beforeBalances);
assert.deepEqual(refundAccounting,beforeAccounting);
assert.equal((await buyerClient.getService(serviceId)).active,false);
Object.assign(record,{network:'Stellar Testnet',stage:'REFUNDED',totalAtomic:String(total),balanceRefunded:refundBalances,accountingRefunded:refundAccounting,passed:true});save();
console.log(JSON.stringify({serviceId:String(serviceId),jobs:record.jobs.map((x:any)=>({jobId:x.jobId,price:x.price,fee:x.fee,fundingHash:x.fundingHash,refundHash:x.refundHash})),totalAtomic:String(total),passed:true}));
