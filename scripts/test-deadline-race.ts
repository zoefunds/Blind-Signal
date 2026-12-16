import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {Account,Address,Contract,TransactionBuilder,rpc,scValToNative,type Transaction} from '@stellar/stellar-sdk';
import {groth16} from 'snarkjs';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {commitment,encodeProof,fieldBytes,randomField} from '../packages/zk/encoding.mjs';
import {deployment} from './protocol-lib.js';
import {identity,json,openPrivate,sealPrivate,SAC} from './testnet-lib.mjs';

const path='docs/evidence/deadline-race.json';
const record:Record<string,any>=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):{};
const save=()=>json(path,record);
async function verifyHorizon(){
  const cases:[string,boolean][]=[['activateHash',true],['publishHash',true],['fundingHash',true],['settlementHash',false],['refundHash',true],['deactivateHash',true]];
  const outcomes:Record<string,{hash:string;successful:boolean;ledger:number}>={};
  for(const [name,expected] of cases){
    const hash=record[name];assert.match(hash,/^[0-9a-f]{64}$/);
    const response=await fetch(`${deployment.horizonUrl}/transactions/${hash}`,{signal:AbortSignal.timeout(15000)});
    assert.equal(response.status,200,`Horizon transaction ${name}`);
    const tx=await response.json() as {successful:boolean;ledger:number};
    assert.equal(tx.successful,expected,`Horizon outcome ${name}`);
    outcomes[name]={hash,successful:tx.successful,ledger:tx.ledger};
  }
  assert(outcomes.settlementHash.ledger<outcomes.refundHash.ledger);
  record.horizon=outcomes;save();
}
if(record.passed){await verifyHorizon();console.log(JSON.stringify({reconciled:true,jobId:record.jobId,passed:true}));process.exit(0);}
const buyer=identity('buyer'),provider=identity('provider');
const signer=(key:any)=>({publicKey:key.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async(xdr:string)=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(key);return tx.toXDR();}});
const buyerClient=new BlindSignalClient(deployment,signer(buyer));
const providerClient=new BlindSignalClient(deployment,signer(provider));
await buyerClient.verifyDeployment();
const serviceId=6n;
const service=await buyerClient.getService(serviceId);
assert.equal(service.provider,provider.publicKey());
assert.equal(service.terms.price,5_000_000n);
assert.equal(service.terms.timeout,120n);
const confirmed=async(hash:string)=>{const tx=await buyerClient.server.getTransaction(hash);assert.equal(tx.status,'SUCCESS',`reconcile ${hash}`);return tx;};
if(!(await buyerClient.getService(serviceId)).active){
  if(record.activateHash)await confirmed(record.activateHash);
  else{const result=await providerClient.mutate<void>('set_service_active',{id:serviceId,active:true},hash=>{record.activateHash=hash;record.stage='ACTIVATION_SIGNED_UNRESOLVED';save();});assert.equal(result.status,'SUCCESS');}
}
assert.equal((await buyerClient.getService(serviceId)).active,true);
const version=BigInt(record.snapshotVersion??(await buyerClient.getService(serviceId)).latest+1n);
record.snapshotVersion=String(version);save();
const witnessPath=`private/deadline-race-snapshot-v${version}.enc.json`;
let witness:any;
if(existsSync(witnessPath))witness=openPrivate(witnessPath);
else{
  witness={values:['1',...Array(15).fill('0')],salt:randomField(),scope_tag:BigInt('0x'+Buffer.from(service.scope_tag).toString('hex')).toString(),snapshot_version:String(version),template_id:'1'};
  witness.root=await commitment(witness);sealPrivate(witnessPath,witness);
}
assert.equal(await commitment(witness),witness.root);
if(record.publishHash)await confirmed(record.publishHash);
else{
  const published=await providerClient.mutate<void>('publish_snapshot',{id:serviceId,params:{version,root:fieldBytes(witness.root),observed_at:(await buyerClient.ledger()).timestamp,provenance_hash:createHash('sha256').update('PROVIDER_SELF_ATTESTED_SYNTHETIC_DEADLINE_TEST').digest()}},hash=>{record.publishHash=hash;record.stage='SNAPSHOT_SIGNED_UNRESOLVED';save();});
  assert.equal(published.status,'SUCCESS');
}
let jobId:bigint;
if(record.fundingHash){const tx=await confirmed(record.fundingHash);jobId=buyerClient.abi.spec.funcResToNative('create_direct_job',tx.returnValue!) as bigint;}
else{
  const {expiresAt,fee,payout,asOfLedger,...quote}=await buyerClient.quote(serviceId,1n);
  const funded=await buyerClient.mutate<bigint>('create_direct_job',{buyer:buyer.publicKey(),quote},hash=>{record.fundingHash=hash;record.stage='FUNDING_SIGNED_UNRESOLVED';save();});
  assert.equal(funded.status,'SUCCESS');jobId=funded.result;
}
record.jobId=String(jobId);record.stage='FUNDED';save();
const job=await buyerClient.getJob(jobId);
assert.equal(job.status,1);
assert.equal(job.terms.snapshot.data.version,version);
const config=await buyerClient.getConfig();
async function balance(address:string){
  const source=await buyerClient.server.getAccount(buyer.publicKey());
  const tx=new TransactionBuilder(new Account(buyer.publicKey(),source.sequenceNumber()),{fee:'1000',networkPassphrase:deployment.networkPassphrase})
    .addOperation(new Contract(SAC).call('balance',Address.fromString(address).toScVal())).setTimeout(180).build();
  const sim=await buyerClient.server.simulateTransaction(tx);assert(rpc.Api.isSimulationSuccess(sim));
  return scValToNative(sim.result.retval) as bigint;
}
async function balances(){return {buyer:await balance(buyer.publicKey()),protocol:await balance(deployment.protocolId),provider:await balance(provider.publicKey()),treasury:await balance(config.treasury)};}
const before=await balances(),accountingBefore=await buyerClient.getAccounting();
record.balanceFunded=before;record.accountingFunded=accountingBefore;record.expiresAt=String(job.terms.expires_at);save();
const input={...witness,threshold:job.terms.threshold.toString(),job_context:BigInt('0x'+Buffer.from(job.context).toString('hex')).toString()};
const valid=await groth16.fullProve(input,'circuits/build/threshold_sum_v1_js/threshold_sum_v1.wasm','circuits/build/threshold.zkey');
const pinnedVK=JSON.parse(readFileSync('circuits/build/verification_key.json','utf8'));
assert(await groth16.verify(pinnedVK,valid.publicSignals,valid.proof));
const proof=encodeProof(valid.proof),signals=valid.publicSignals.map(fieldBytes);
let settlement:Transaction;
const privatePath=`private/deadline-race-settlement-${jobId}.enc.json`;
if(record.settlementHash){
  assert(existsSync(privatePath),'signed settlement unavailable for reconciliation');
  settlement=TransactionBuilder.fromXDR(openPrivate(privatePath).xdr,deployment.networkPassphrase) as Transaction;
  assert.equal(Buffer.from(settlement.hash()).toString('hex'),record.settlementHash);
}
else{
  const built=await providerClient.buildMutation('settle_job',{id:jobId,proof,signals},provider.publicKey());
  settlement=TransactionBuilder.fromXDR(built.transaction.toXDR(),deployment.networkPassphrase) as Transaction;
  settlement.sign(provider);
  record.settlementHash=Buffer.from(settlement.hash()).toString('hex');
  // Signed XDR is kept only in ignored private storage, never public evidence.
  if(!existsSync(privatePath))sealPrivate(privatePath,{xdr:settlement.toXDR()});
  record.stage='SETTLEMENT_SIGNED';save();
}
if(!record.settlementHash)record.settlementHash=Buffer.from(settlement.hash()).toString('hex');
const now=(await buyerClient.ledger()).timestamp;
assert(now<job.terms.expires_at-10n,'proof preparation must finish before deadline');
record.proofVerifiedLocally=true;record.settlementPreparedAt=String(now);save();
while((await buyerClient.ledger()).timestamp<job.terms.expires_at)await new Promise(resolve=>setTimeout(resolve,900));
record.boundaryObservedAt=String((await buyerClient.ledger()).timestamp);record.stage='BOUNDARY_REACHED';save();

// Separate provider and buyer sources race at the first expired ledger. The provider's
// preprepared proof must fail; the buyer's refund must be the only terminal transfer.
const settlementSend=buyerClient.server.sendTransaction(settlement).then(x=>({status:x.status,hash:x.hash}),e=>({status:'ERROR',error:String(e)}));
const refundSend=buyerClient.mutate<void>('refund_job',{id:jobId},hash=>{record.refundHash=hash;record.stage='REFUND_SIGNED_UNRESOLVED';save();});
const [sent,refund]=await Promise.all([settlementSend,refundSend]);
record.settlementSend=sent;save();
assert.equal(sent.hash,record.settlementHash,'submitted settlement hash');
assert.equal(refund.status,'SUCCESS','refund must succeed');
record.refundHash=refund.hash;record.refundLedger=refund.ledger;save();
let settlementStatus='NOT_FOUND',settlementLedger:number|null=null;
for(let attempt=0;attempt<20;attempt++){
  const tx=await buyerClient.server.getTransaction(record.settlementHash);
  if(tx.status!=='NOT_FOUND'){settlementStatus=tx.status;settlementLedger=tx.ledger??null;break;}
  await new Promise(resolve=>setTimeout(resolve,1000));
}
assert.equal(settlementStatus,'FAILED','expired provider settlement must fail on ledger');
record.settlementStatus=settlementStatus;record.settlementLedger=settlementLedger;save();
const terminal=await buyerClient.getJob(jobId),after=await balances(),accountingAfter=await buyerClient.getAccounting();
assert.equal(terminal.status,3);
assert.equal(after.buyer-before.buyer,job.terms.price);
assert.equal(before.protocol-after.protocol,job.terms.price);
assert.equal(after.provider,before.provider);
assert.equal(after.treasury,before.treasury);
assert.equal(accountingBefore.pending-accountingAfter.pending,job.terms.price);
assert.equal(accountingAfter.available,accountingBefore.available);
assert.equal((await buyerClient.getCounters()).jobs,jobId);
const refundTx=await confirmed(record.refundHash);
assert.equal(refundTx.ledger,refund.ledger);
if((await buyerClient.getService(serviceId)).active){
  const inactive=await providerClient.mutate<void>('set_service_active',{id:serviceId,active:false},hash=>{record.deactivateHash=hash;record.stage='DEACTIVATION_SIGNED_UNRESOLVED';save();});
  assert.equal(inactive.status,'SUCCESS');
}
Object.assign(record,{network:'Stellar Testnet',stage:'REFUNDED',settlementStatus,settlementLedger,balanceTerminal:after,accountingTerminal:accountingAfter,terminalStatus:terminal.status,passed:true});
save();
await verifyHorizon();
console.log(JSON.stringify({jobId:String(jobId),fundingHash:record.fundingHash,settlementHash:record.settlementHash,settlementStatus,refundHash:record.refundHash,deactivateHash:record.deactivateHash,passed:true}));
process.exit(0);
