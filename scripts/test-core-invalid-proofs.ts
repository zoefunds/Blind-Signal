import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {Account,Address,Contract,TransactionBuilder,scValToNative,rpc,type Transaction} from '@stellar/stellar-sdk';
import {groth16,zKey} from 'snarkjs';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {FIELD,encodeProof,fieldBytes} from '../packages/zk/encoding.mjs';
import {deployment} from './protocol-lib.js';
import {identity,openPrivate,json,SAC} from './testnet-lib.mjs';

const path='docs/evidence/core-invalid-proofs.json';
const alternateZkey='/tmp/blindsignal-wrong-vk.zkey';
const buyer=identity('buyer'),provider=identity('provider');
const signer={publicKey:buyer.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async(xdr:string)=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(buyer);return tx.toXDR();}};
const client=new BlindSignalClient(deployment,signer);
await client.verifyDeployment();
if(!existsSync(alternateZkey))await zKey.contribute('circuits/build/initial.zkey',alternateZkey,'BlindSignal wrong-VK negative test',randomBytes(64).toString('hex'));
const alternateVK=await zKey.exportVerificationKey(alternateZkey);
const pinnedVK=JSON.parse(readFileSync('circuits/build/verification_key.json','utf8'));
const alternateVkHash=createHash('sha256').update(JSON.stringify(alternateVK)).digest('hex');
assert.notEqual(alternateVkHash,createHash('sha256').update(JSON.stringify(pinnedVK)).digest('hex'));

let fundingHash:string,jobId:bigint;
const prior=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):null;
if(prior?.passed){console.log(JSON.stringify({jobId:prior.jobId,fundingHash:prior.fundingHash,refundHash:prior.refundHash,checks:prior.checks.length,reconciled:true,passed:true}));process.exit(0);}
if(prior?.fundingHash){
  fundingHash=prior.fundingHash;
  const tx=await client.server.getTransaction(fundingHash);
  if(tx.status!=='SUCCESS')throw new Error(`FUNDING_RECONCILIATION_REQUIRED:${fundingHash}:${tx.status}`);
  jobId=client.abi.spec.funcResToNative('create_direct_job',tx.returnValue!) as bigint;
}else{
  const {expiresAt,fee,payout,asOfLedger,...quote}=await client.quote(3n,500n);
  const created=await client.mutate<bigint>('create_direct_job',{buyer:buyer.publicKey(),quote},hash=>json(path,{stage:'FUNDING_SIGNED_UNRESOLVED',fundingHash:hash}));
  if(created.status!=='SUCCESS')throw new Error(`FUNDING_RECONCILIATION_REQUIRED:${created.hash}:${created.status}`);
  jobId=created.result;fundingHash=created.hash;
  json(path,{stage:'FUNDED',fundingHash,jobId:String(jobId)});
}

const job=await client.getJob(jobId);
assert.equal(job.status,1,'negative proof job must be funded');
assert.equal(job.terms.service_id,3n,'test job must use timeout-only service');
assert.equal(job.terms.provider,provider.publicKey());
const snapshot=openPrivate(`private/timeout-snapshot-v${job.terms.snapshot.data.version}.enc.json`);
assert.equal(snapshot.root,BigInt('0x'+Buffer.from(job.terms.snapshot.data.root).toString('hex')).toString());
const input={...snapshot,threshold:job.terms.threshold.toString(),job_context:BigInt('0x'+Buffer.from(job.context).toString('hex')).toString()};
const [valid,wrongVK]=await Promise.all([
  groth16.fullProve(input,'circuits/build/threshold_sum_v1_js/threshold_sum_v1.wasm','circuits/build/threshold.zkey'),
  groth16.fullProve(input,'circuits/build/threshold_sum_v1_js/threshold_sum_v1.wasm',alternateZkey),
]);
assert.deepEqual(wrongVK.publicSignals,valid.publicSignals);
assert(await groth16.verify(pinnedVK,valid.publicSignals,valid.proof));
assert(await groth16.verify(alternateVK,wrongVK.publicSignals,wrongVK.proof));
assert.equal(await groth16.verify(pinnedVK,wrongVK.publicSignals,wrongVK.proof),false);

const proof=encodeProof(valid.proof),signals=valid.publicSignals.map(fieldBytes);
const source=await client.server.getAccount(provider.publicKey());
async function simulate(p:Uint8Array,s:Uint8Array[]){
  const tx=new TransactionBuilder(new Account(provider.publicKey(),source.sequenceNumber()),{fee:'1000',networkPassphrase:deployment.networkPassphrase})
    .addOperation(new Contract(deployment.protocolId).call('settle_job',...client.abi.spec.funcArgsToScVals('settle_job',{id:jobId,proof:p,signals:s})))
    .setTimeout(180).build();
  const result=await client.server.simulateTransaction(tx);
  return {accepted:rpc.Api.isSimulationSuccess(result),error:result.error??null};
}
async function balance(address:string){
  const tx=new TransactionBuilder(new Account(buyer.publicKey(),(await client.server.getAccount(buyer.publicKey())).sequenceNumber()),{fee:'1000',networkPassphrase:deployment.networkPassphrase})
    .addOperation(new Contract(SAC).call('balance',Address.fromString(address).toScVal())).setTimeout(180).build();
  const sim=await client.server.simulateTransaction(tx);
  assert(rpc.Api.isSimulationSuccess(sim));
  return scValToNative(sim.result.retval) as bigint;
}
const addresses={buyer:buyer.publicKey(),protocol:deployment.protocolId,provider:provider.publicKey()};
async function balances(){return Object.fromEntries(await Promise.all(Object.entries(addresses).map(async([key,address])=>[key,String(await balance(address))])));}
let before:{[key:string]:string}|undefined,after:{[key:string]:string}|undefined;
let checks:{name:string;accepted:boolean;error:string|null}[]=[];
let testError:unknown;
try{
  before=await balances();
  const control=await simulate(proof,signals);
  assert.equal(control.accepted,true,`valid pinned proof positive control: ${control.error}`);
  const badPoint=Buffer.from(proof);badPoint[0]=255;
  const modified=Buffer.from(proof);modified[0]^=1;
  const wrongOrder=Buffer.from(proof);proof.copy(wrongOrder,64,96,128);proof.copy(wrongOrder,96,64,96);
  const noncanonical=signals.map(x=>Buffer.from(x));noncanonical[0]=Buffer.from(FIELD.toString(16).padStart(64,'0'),'hex');
  const cases=[
    {name:'alternate-valid-VK',proof:encodeProof(wrongVK.proof),signals,expected:12},
    {name:'modified-proof-byte',proof:modified,signals},
    {name:'malformed-curve-point',proof:badPoint,signals},
    {name:'wrong-G2-limb-order',proof:wrongOrder,signals},
    {name:'noncanonical-scalar',proof,signals:noncanonical,expected:13},
    {name:'wrong-signal-count',proof,signals:signals.slice(1),expected:13},
    {name:'short-proof',proof:proof.subarray(0,255),signals},
  ];
  checks=await Promise.all(cases.map(async item=>{
    let outcome:{accepted:boolean;error:string|null};
    try{outcome=await simulate(item.proof,item.signals);}catch(error){outcome={accepted:false,error:String(error)};}
    assert.equal(outcome.accepted,false,`${item.name} rejected`);
    if(item.expected)assert((outcome.error??'').includes(`#${item.expected}`),`${item.name} contract error`);
    return {name:item.name,...outcome};
  }));
  after=await balances();
  assert.deepEqual(after,before,'all SAC balances unchanged by invalid proof simulations');
  assert.deepEqual(await client.getJob(jobId),job,'funded job unchanged by invalid proof simulations');
  json(path,{stage:'INVALID_PROOFS_REJECTED',fundingHash,jobId:String(jobId),alternateVkHash,positiveControl:true,checks,balanceBefore:before,balanceAfter:after});
}catch(error){
  testError=error;
}
{
  let current=await client.getJob(jobId);
  if(current.status===1){
    while((await client.ledger()).timestamp<current.terms.expires_at)await new Promise(resolve=>setTimeout(resolve,2000));
    const priorRefund=existsSync(path)?JSON.parse(readFileSync(path,'utf8')).refundHash:null;
    if(priorRefund){
      const tx=await client.server.getTransaction(priorRefund);
      if(tx.status!=='SUCCESS')throw new Error(`REFUND_RECONCILIATION_REQUIRED:${priorRefund}:${tx.status}`);
    }else{
      const refunded=await client.mutate<void>('refund_job',{id:jobId},hash=>json(path,{stage:'REFUND_SIGNED_UNRESOLVED',fundingHash,jobId:String(jobId),refundHash:hash,alternateVkHash,checks,balanceBefore:before,balanceAfter:after}));
      if(refunded.status!=='SUCCESS')throw new Error(`REFUND_RECONCILIATION_REQUIRED:${refunded.hash}:${refunded.status}`);
      json(path,{stage:'REFUNDED',fundingHash,jobId:String(jobId),refundHash:refunded.hash,alternateVkHash,positiveControl:true,checks,balanceBefore:before,balanceAfter:after});
    }
    current=await client.getJob(jobId);
  }
  assert.equal(current.status,3,'negative test escrow fully refunded');
}
if(testError)throw testError;
const evidence=JSON.parse(readFileSync(path,'utf8'));
assert.equal(evidence.checks.length,7);
assert(evidence.checks.every((c:{accepted:boolean})=>!c.accepted));
evidence.refundBalance=await balances();
assert.equal(BigInt(evidence.refundBalance.buyer)-BigInt(evidence.balanceAfter.buyer),job.terms.price);
assert.equal(BigInt(evidence.balanceAfter.protocol)-BigInt(evidence.refundBalance.protocol),job.terms.price);
assert.equal(evidence.refundBalance.provider,evidence.balanceAfter.provider);
evidence.passed=true;
json(path,evidence);
console.log(JSON.stringify({jobId:String(jobId),fundingHash,refundHash:evidence.refundHash,checks:checks.length,positiveControl:true,balancesUnchanged:true,refundConfirmed:true,passed:true}));
process.exit(0);
