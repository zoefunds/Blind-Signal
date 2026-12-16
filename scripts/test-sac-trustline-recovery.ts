import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {Account,Address,Contract,Operation,TransactionBuilder,rpc,scValToNative,type Transaction} from '@stellar/stellar-sdk';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {deployment} from './protocol-lib.js';
import {horizon,identity,json,SAC,USDC} from './testnet-lib.mjs';

const path='docs/evidence/sac-trustline-recovery.json';
const record:Record<string,any>=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):{};
if(record.passed){console.log(JSON.stringify({reconciled:true,jobId:record.jobId,passed:true}));process.exit(0);}
const save=()=>json(path,record);
const buyer=identity('buyer'),agent=identity('agent');
const signer=(key:any)=>({publicKey:key.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async(xdr:string)=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(key);return tx.toXDR();}});
const buyerClient=new BlindSignalClient(deployment,signer(buyer));
const agentClient=new BlindSignalClient(deployment,signer(agent));
await buyerClient.verifyDeployment();
async function confirmedClassic(hash:string){const tx=await horizon.transactions().transaction(hash).call();assert.equal(tx.successful,true,`classic transaction ${hash} must reconcile`);return tx;}
async function confirmedRpc(hash:string){const tx=await buyerClient.server.getTransaction(hash);assert.equal(tx.status,'SUCCESS',`RPC transaction ${hash} must reconcile`);return tx;}
async function sendClassic(name:string,key:any,operation:any){
  const field=`${name}Hash`;
  if(record[field])return confirmedClassic(record[field]);
  const account=await horizon.loadAccount(key.publicKey());
  const tx=new TransactionBuilder(account,{fee:'1000',networkPassphrase:deployment.networkPassphrase}).addOperation(operation).setTimeout(180).build();
  tx.sign(key);record[field]=Buffer.from(tx.hash()).toString('hex');record.stage=`${name.toUpperCase()}_SIGNED_UNRESOLVED`;save();
  const sent=await horizon.submitTransaction(tx);assert.equal(sent.successful,true);return sent;
}
async function trustlinePresent(){
  const account=await horizon.loadAccount(agent.publicKey());
  return account.balances.some((entry:any)=>entry.asset_code==='USDC'&&entry.asset_issuer===USDC.issuer);
}
async function balance(address:string){
  const account=await buyerClient.server.getAccount(buyer.publicKey());
  const tx=new TransactionBuilder(new Account(buyer.publicKey(),account.sequenceNumber()),{fee:'1000',networkPassphrase:deployment.networkPassphrase})
    .addOperation(new Contract(SAC).call('balance',Address.fromString(address).toScVal())).setTimeout(180).build();
  const sim=await buyerClient.server.simulateTransaction(tx);assert(rpc.Api.isSimulationSuccess(sim));
  return scValToNative(sim.result.retval) as bigint;
}
async function balances(){return {buyer:await balance(buyer.publicKey()),agent:await balance(agent.publicKey()),protocol:await balance(deployment.protocolId)};}
const before=record.balanceBefore?Object.fromEntries(Object.entries(record.balanceBefore).map(([key,value])=>[key,BigInt(value as string)])):await balances();
const accountingBefore=record.accountingBefore?{available:BigInt(record.accountingBefore.available),pending:BigInt(record.accountingBefore.pending)}:await buyerClient.getAccounting();
const jobsBefore=record.jobsBefore?BigInt(record.jobsBefore):(await buyerClient.getCounters()).jobs;
assert.equal(before.agent,0n);
Object.assign(record,{network:'Stellar Testnet',balanceBefore:before,accountingBefore,jobsBefore:String(jobsBefore)});save();

if(!record.restoreTrustHash){
  await sendClassic('removeTrust',agent,Operation.changeTrust({asset:USDC,limit:'0'}));
  assert.equal(await trustlinePresent(),false);
  const {expiresAt,fee,payout,asOfLedger,...quote}=await buyerClient.quote(3n,500n);
  let failure='';
  try{await agentClient.buildMutation('create_direct_job',{buyer:agent.publicKey(),quote},agent.publicKey());}
  catch(cause){failure=String(cause);}
  assert.match(failure,/TX_SIMULATION_FAILED/,'official SAC debit must fail without trustline');
  assert.equal((await buyerClient.getCounters()).jobs,jobsBefore,'failed transfer cannot persist a job');
  assert.deepEqual(await buyerClient.getAccounting(),accountingBefore,'failed transfer cannot change accounting');
  assert.equal(await balance(deployment.protocolId),before.protocol,'official escrow unchanged');
  record.noTrustlineError=failure;record.failedTransferRolledBack=true;record.stage='NO_TRUSTLINE_REJECTED';save();
}
await sendClassic('restoreTrust',agent,Operation.changeTrust({asset:USDC}));
assert.equal(await trustlinePresent(),true);
await sendClassic('fundAgent',buyer,Operation.payment({destination:agent.publicKey(),asset:USDC,amount:'0.5'}));
assert.equal(await balance(agent.publicKey()),5_000_000n);
let jobId:bigint;
if(record.jobFundingHash){const tx=await confirmedRpc(record.jobFundingHash);jobId=buyerClient.abi.spec.funcResToNative('create_direct_job',tx.returnValue!) as bigint;}
else{
  const {expiresAt,fee,payout,asOfLedger,...quote}=await agentClient.quote(3n,500n);
  const funded=await agentClient.mutate<bigint>('create_direct_job',{buyer:agent.publicKey(),quote},hash=>{record.jobFundingHash=hash;record.stage='JOB_SIGNED_UNRESOLVED';save();});
  assert.equal(funded.status,'SUCCESS');jobId=funded.result;
}
record.jobId=String(jobId);save();
const job=await buyerClient.getJob(jobId);
assert.equal(job.terms.buyer,agent.publicKey());
assert.equal(job.terms.price,5_000_000n);
assert(job.status===1||job.status===3);
if(job.status===1){
  assert.equal(await balance(agent.publicKey()),0n);
  assert.equal(await balance(deployment.protocolId),before.protocol+job.terms.price);
  while((await buyerClient.ledger()).timestamp<job.terms.expires_at)await new Promise(resolve=>setTimeout(resolve,2000));
  if(record.refundHash)await confirmedRpc(record.refundHash);
  else{const refunded=await agentClient.mutate<void>('refund_job',{id:jobId},hash=>{record.refundHash=hash;record.stage='REFUND_SIGNED_UNRESOLVED';save();});assert.equal(refunded.status,'SUCCESS');}
}else assert(record.refundHash,'recovered job already refunded; refund hash required');
assert.equal((await buyerClient.getJob(jobId)).status,3);
if(!record.returnFundsHash)assert.equal(await balance(agent.publicKey()),job.terms.price);
await sendClassic('returnFunds',agent,Operation.payment({destination:buyer.publicKey(),asset:USDC,amount:'0.5'}));
assert.equal(await trustlinePresent(),true,'original agent trustline restored');
assert.deepEqual(await balances(),before,'official USDC balances returned to baseline');
assert.deepEqual(await buyerClient.getAccounting(),accountingBefore);
assert.equal((await buyerClient.getCounters()).jobs,jobsBefore+1n,'only the recovered purchase created a job');
Object.assign(record,{stage:'RECOVERED',balanceAfter:before,accountingAfter:accountingBefore,passed:true});save();
console.log(JSON.stringify({jobId:String(jobId),removeTrustHash:record.removeTrustHash,restoreTrustHash:record.restoreTrustHash,fundAgentHash:record.fundAgentHash,jobFundingHash:record.jobFundingHash,refundHash:record.refundHash,returnFundsHash:record.returnFundsHash,passed:true}));
