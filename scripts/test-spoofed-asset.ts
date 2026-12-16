import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {Account,Address,Asset,Contract,Operation,TransactionBuilder,nativeToScVal,rpc,scValToNative} from '@stellar/stellar-sdk';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {deployment} from './protocol-lib.js';
import {horizon,identity,json,SAC} from './testnet-lib.mjs';

const path='docs/evidence/spoofed-asset.json';
const record:Record<string,any>=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):{};
if(record.passed){console.log(JSON.stringify({reconciled:true,fakeSac:record.fakeSac,passed:true}));process.exit(0);}
const save=()=>json(path,record);
const issuer=identity('provider'),agent=identity('agent');
const client=new BlindSignalClient(deployment);
await client.verifyDeployment();
const fakeAsset=new Asset('USDC',issuer.publicKey());
const fakeSac=fakeAsset.contractId(deployment.networkPassphrase);
assert.notEqual(fakeAsset.issuer,deployment.asset.issuer);
assert.notEqual(fakeSac,SAC);
assert.equal((await client.getConfig()).asset,SAC);
Object.assign(record,{network:'Stellar Testnet',fakeCode:'USDC',fakeIssuer:issuer.publicKey(),fakeSac,officialIssuer:deployment.asset.issuer,officialSac:SAC});save();

async function confirmedRpc(hash:string){const tx=await client.server.getTransaction(hash);assert.equal(tx.status,'SUCCESS',`RPC transaction ${hash} must reconcile`);return tx;}
async function confirmedClassic(hash:string){const tx=await horizon.transactions().transaction(hash).call();assert.equal(tx.successful,true,`classic transaction ${hash} must reconcile`);return tx;}
async function sendClassic(name:string,key:any,operation:any){
  const field=`${name}Hash`;
  if(record[field])return confirmedClassic(record[field]);
  const account=await horizon.loadAccount(key.publicKey());
  const tx=new TransactionBuilder(account,{fee:'1000',networkPassphrase:deployment.networkPassphrase}).addOperation(operation).setTimeout(180).build();
  tx.sign(key);record[field]=Buffer.from(tx.hash()).toString('hex');record.stage=`${name.toUpperCase()}_SIGNED_UNRESOLVED`;save();
  const sent=await horizon.submitTransaction(tx);assert.equal(sent.successful,true);
  return sent;
}
if(record.deployHash)await confirmedRpc(record.deployHash);
else{
  const account=await client.server.getAccount(issuer.publicKey());
  const tx=new TransactionBuilder(new Account(issuer.publicKey(),account.sequenceNumber()),{fee:'1000',networkPassphrase:deployment.networkPassphrase})
    .addOperation(Operation.createStellarAssetContract({asset:fakeAsset})).setTimeout(180).build();
  const prepared=await client.server.prepareTransaction(tx);
  prepared.sign(issuer);
  record.deployHash=Buffer.from(prepared.hash()).toString('hex');record.stage='SPOOF_SAC_SIGNED_UNRESOLVED';save();
  const sent=await client.server.sendTransaction(prepared);
  assert.notEqual(sent.status,'ERROR');
  let result=await client.server.getTransaction(record.deployHash);
  for(let attempt=0;result.status==='NOT_FOUND'&&attempt<20;attempt++){
    await new Promise(resolve=>setTimeout(resolve,1000));
    result=await client.server.getTransaction(record.deployHash);
  }
  assert.equal(result.status,'SUCCESS','spoof SAC deployment must confirm');
}
await sendClassic('trustline',agent,Operation.changeTrust({asset:fakeAsset}));
await sendClassic('fakePayment',issuer,Operation.payment({destination:agent.publicKey(),asset:fakeAsset,amount:'0.5'}));

async function balance(contractId:string,address:string){
  const source=await client.server.getAccount(agent.publicKey());
  const tx=new TransactionBuilder(new Account(agent.publicKey(),source.sequenceNumber()),{fee:'1000',networkPassphrase:deployment.networkPassphrase})
    .addOperation(new Contract(contractId).call('balance',Address.fromString(address).toScVal())).setTimeout(180).build();
  const sim=await client.server.simulateTransaction(tx);assert(rpc.Api.isSimulationSuccess(sim));
  return scValToNative(sim.result.retval) as bigint;
}
async function balances(){return {agentOfficial:await balance(SAC,agent.publicKey()),agentFake:await balance(fakeSac,agent.publicKey()),protocolOfficial:await balance(SAC,deployment.protocolId),protocolFake:await balance(fakeSac,deployment.protocolId)};}
async function cleanupBalances(){
  const account=await horizon.loadAccount(agent.publicKey());
  const fakeTrustline=account.balances.find((entry:any)=>entry.asset_code==='USDC'&&entry.asset_issuer===issuer.publicKey());
  assert.equal(fakeTrustline,undefined,'spoof trustline must be removed');
  return {agentOfficial:await balance(SAC,agent.publicKey()),agentFake:0n,protocolOfficial:await balance(SAC,deployment.protocolId),protocolFake:await balance(fakeSac,deployment.protocolId)};
}
if(record.removeTrustlineHash){
  await confirmedClassic(record.fakeReturnHash);
  await confirmedClassic(record.removeTrustlineHash);
  assert.equal(record.fakeTransferSimulationAccepted,true);
  assert.equal(record.officialPurchaseRejected,true);
  const after=await cleanupBalances();
  assert.equal(after.agentOfficial,0n);
  assert.equal(after.protocolOfficial,BigInt(record.balanceBefore.protocolOfficial));
  assert.equal(after.protocolFake,BigInt(record.balanceBefore.protocolFake));
  assert.deepEqual(await client.getAccounting(),{available:BigInt(record.accountingBefore.available),pending:BigInt(record.accountingBefore.pending)});
  assert.equal((await client.getCounters()).jobs,BigInt(record.jobsBefore));
  Object.assign(record,{stage:'CLEANED_UP',balanceAfterCleanup:after,passed:true});save();
  console.log(JSON.stringify({fakeSac,purchaseError:record.purchaseError,reconciled:true,passed:true}));
  process.exit(0);
}
const before=await balances();
assert.equal(before.agentOfficial,0n);
assert.equal(before.agentFake,5_000_000n);
const accountingBefore=await client.getAccounting();
const countersBefore=await client.getCounters();
record.balanceBefore=before;record.accountingBefore=accountingBefore;record.jobsBefore=String(countersBefore.jobs);save();

// The same-symbol asset can be sent through its own SAC, but simulation does
// not change balances and it cannot satisfy the protocol's pinned SAC debit.
const source=await client.server.getAccount(agent.publicKey());
const fakeTransfer=new TransactionBuilder(new Account(agent.publicKey(),source.sequenceNumber()),{fee:'1000',networkPassphrase:deployment.networkPassphrase})
  .addOperation(new Contract(fakeSac).call('transfer',Address.fromString(agent.publicKey()).toScVal(),Address.fromString(deployment.protocolId).toScVal(),nativeToScVal(5_000_000n,{type:'i128'})))
  .setTimeout(180).build();
const fakeSimulation=await client.server.simulateTransaction(fakeTransfer);
assert(rpc.Api.isSimulationSuccess(fakeSimulation),'fake SAC transfer should be independently valid');
const {expiresAt,fee,payout,asOfLedger,...quote}=await client.quote(3n,500n);
let purchaseError='';
try{await client.buildMutation('create_direct_job',{buyer:agent.publicKey(),quote},agent.publicKey());}
catch(cause){purchaseError=String(cause);}
assert(purchaseError.includes('TX_SIMULATION_FAILED'),'fake balance must not fund an official-USDC job');
assert.deepEqual(await balances(),before);
assert.deepEqual(await client.getAccounting(),accountingBefore);
assert.equal((await client.getCounters()).jobs,countersBefore.jobs);
record.fakeTransferSimulationAccepted=true;record.officialPurchaseRejected=true;record.purchaseError=purchaseError;record.balanceAfterSimulation=before;record.accountingAfterSimulation=accountingBefore;record.jobsAfter=String(countersBefore.jobs);save();

await sendClassic('fakeReturn',agent,Operation.payment({destination:issuer.publicKey(),asset:fakeAsset,amount:'0.5'}));
await sendClassic('removeTrustline',agent,Operation.changeTrust({asset:fakeAsset,limit:'0'}));
const after=await cleanupBalances();
assert.equal(after.agentOfficial,0n);
assert.equal(after.agentFake,0n);
assert.equal(after.protocolOfficial,before.protocolOfficial);
assert.equal(after.protocolFake,before.protocolFake);
assert.deepEqual(await client.getAccounting(),accountingBefore);
assert.equal((await client.getCounters()).jobs,countersBefore.jobs);
Object.assign(record,{stage:'CLEANED_UP',balanceAfterCleanup:after,passed:true});save();
console.log(JSON.stringify({fakeSac,deployHash:record.deployHash,trustlineHash:record.trustlineHash,fakePaymentHash:record.fakePaymentHash,fakeReturnHash:record.fakeReturnHash,removeTrustlineHash:record.removeTrustlineHash,purchaseError,passed:true}));
