import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {Account,Address,Contract,Operation,TransactionBuilder,rpc,scValToNative,type Transaction} from '@stellar/stellar-sdk';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {deployment} from './protocol-lib.js';
import {classic,identity,json,SAC,USDC} from './testnet-lib.mjs';

const staggered=process.argv.includes('--staggered');
const path=staggered?'docs/evidence/hosted-provider-staggered.json':'docs/evidence/hosted-provider-concurrency.json';
const record:Record<string,any>=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):{};
const save=()=>json(path,record);
const buyer=identity('buyer'),agent=identity('agent'),provider=identity('provider');
const signer=(key:any)=>({publicKey:key.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async(xdr:string)=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(key);return tx.toXDR();}});
const buyerClient=new BlindSignalClient(deployment,signer(buyer));
const agentClient=new BlindSignalClient(deployment,signer(agent));
await buyerClient.verifyDeployment();
const serviceId=1n,threshold=500n,amount=5_000_000n;
const config=await buyerClient.getConfig();
async function balance(address:string){
  const source=await buyerClient.server.getAccount(buyer.publicKey());
  const tx=new TransactionBuilder(new Account(buyer.publicKey(),source.sequenceNumber()),{fee:'1000',networkPassphrase:deployment.networkPassphrase})
    .addOperation(new Contract(SAC).call('balance',Address.fromString(address).toScVal())).setTimeout(180).build();
  const sim=await buyerClient.server.simulateTransaction(tx);assert(rpc.Api.isSimulationSuccess(sim));
  return scValToNative(sim.result.retval) as bigint;
}
async function balances(){return {buyer:await balance(buyer.publicKey()),agent:await balance(agent.publicKey()),protocol:await balance(deployment.protocolId),provider:await balance(provider.publicKey()),treasury:await balance(config.treasury)};}
async function horizon(hash:string,successful=true){
  const response=await fetch(`${deployment.horizonUrl}/transactions/${hash}`,{signal:AbortSignal.timeout(15000)});
  assert.equal(response.status,200);const tx=await response.json() as {successful:boolean;ledger:number};
  assert.equal(tx.successful,successful);return {hash,successful:tx.successful,ledger:tx.ledger};
}
if(record.passed){
  for(const hash of [record.transferHash,...record.fundingHashes,...record.settlementHashes])await horizon(hash);
  for(const failed of record.failedConcurrentFunding??[])await horizon(failed.hash,false);
  console.log(JSON.stringify({reconciled:true,jobIds:record.jobIds,overlapObserved:record.overlapObserved,passed:true}));process.exit(0);
}
if(!record.balanceBefore){record.balanceBefore=await balances();record.accountingBefore=await buyerClient.getAccounting();save();}
const before=Object.fromEntries(Object.entries(record.balanceBefore).map(([k,v])=>[k,BigInt(v as string)])) as Record<string,bigint>;
const accountingBefore={available:BigInt(record.accountingBefore.available),pending:BigInt(record.accountingBefore.pending)};
assert.equal(before.agent,0n,'dedicated agent must have zero official USDC before test transfer');
if(record.transferHash)await horizon(record.transferHash);
else{
  const hash=await classic(buyer,[Operation.payment({destination:agent.publicKey(),asset:USDC,amount:'0.5000000'})]);
  record.transferHash=hash;record.stage='AGENT_FUNDED';save();await horizon(hash);
}
assert.equal(await balance(agent.publicKey()),amount);
if(!record.fundingHashes)record.fundingHashes=[];
if(record.fundingHashes.length===0){
  const [buyerQuote,agentQuote]=await Promise.all([buyerClient.quote(serviceId,threshold),agentClient.quote(serviceId,threshold)]);
  const {expiresAt:a,fee:b,payout:c,asOfLedger:d,...quote1}=buyerQuote;
  const {expiresAt:e,fee:f,payout:g,asOfLedger:h,...quote2}=agentQuote;
  const buyerFunding=()=>buyerClient.mutate<bigint>('create_direct_job',{buyer:buyer.publicKey(),quote:quote1},hash=>{record.fundingHashes[0]=hash;record.stage='BUYER_FUNDING_SIGNED_UNRESOLVED';save();});
  const agentFunding=()=>agentClient.mutate<bigint>('create_direct_job',{buyer:agent.publicKey(),quote:quote2},hash=>{record.fundingHashes[1]=hash;record.stage='AGENT_FUNDING_SIGNED_UNRESOLVED';save();});
  const results=staggered
    ?[await buyerFunding().then(value=>({status:'fulfilled' as const,value})),await agentFunding().then(value=>({status:'fulfilled' as const,value}))]
    :await Promise.allSettled([buyerFunding(),agentFunding()]);
  record.initialFundingCalls=results.map(x=>x.status==='fulfilled'?x.value.status:'THREW');
  record.stage='CONCURRENT_FUNDING_RECONCILE';save();
}
assert.equal(record.fundingHashes.length,2);
for(let n=0;n<2;n++){
  const original=await buyerClient.server.getTransaction(record.fundingHashes[n]);
  assert.notEqual(original.status,'NOT_FOUND','ambiguous funding hash requires reconciliation');
  if(original.status==='FAILED'){
    if(!record.failedConcurrentFunding)record.failedConcurrentFunding=[];
    record.failedConcurrentFunding.push({source:n===0?'buyer':'agent',hash:record.fundingHashes[n],ledger:original.ledger});
    save();
    const source=n===0?buyerClient:agentClient,address=n===0?buyer.publicKey():agent.publicKey();
    const {expiresAt,fee,payout,asOfLedger,...quote}=await source.quote(serviceId,threshold);
    const recovered=await source.mutate<bigint>('create_direct_job',{buyer:address,quote},hash=>{record.fundingHashes[n]=hash;record.stage='RETRY_SIGNED_AFTER_CONFIRMED_FAILURE';save();});
    assert.equal(recovered.status,'SUCCESS');
  }else assert.equal(original.status,'SUCCESS');
}
const funding=await Promise.all(record.fundingHashes.map((x:string)=>horizon(x)));
const jobIds=record.jobIds?.map(BigInt)??await Promise.all(record.fundingHashes.map(async(hash:string)=>{
  const tx=await buyerClient.server.getTransaction(hash);assert.equal(tx.status,'SUCCESS');return buyerClient.abi.spec.funcResToNative('create_direct_job',tx.returnValue!) as bigint;
}));
assert.equal(jobIds.length,2);assert.notEqual(jobIds[0],jobIds[1]);
record.jobIds=jobIds.map(String);record.fundingLedgers=funding.map(x=>x.ledger);save();
const firstStatuses=await Promise.all(jobIds.map((id:bigint)=>buyerClient.getJob(id)));
record.initialStatuses=firstStatuses.map(x=>x.status);save();
record.overlapObserved=record.initialStatuses.every((x:number)=>x===1);save();
let jobs=firstStatuses;
for(let attempt=0;attempt<90&&!jobs.every(x=>x.status===2);attempt++){
  if(jobs.some(x=>x.status===3))throw new Error('HOSTED_JOB_REFUNDED_WITHOUT_SETTLEMENT');
  await new Promise(resolve=>setTimeout(resolve,2000));
  jobs=await Promise.all(jobIds.map((id:bigint)=>buyerClient.getJob(id)));
}
assert(jobs.every(x=>x.status===2),'both hosted jobs must settle');
const reports=await Promise.all(jobIds.map(async(id:bigint)=>{
  const response=await fetch(`https://blind-signal-api.vercel.app/v1/jobs/${id}/telemetry`,{signal:AbortSignal.timeout(15000)});
  assert.equal(response.status,200);const body=await response.json() as {source:string;stage:string;txHash:string};
  assert.equal(body.source,'PROVIDER_REPORTED');assert.equal(body.stage,'SETTLEMENT_CONFIRMED');assert.match(body.txHash,/^[0-9a-f]{64}$/);
  return body;
}));
const hashes=reports.map(x=>x.txHash);assert.notEqual(hashes[0],hashes[1]);
const settlements=await Promise.all(hashes.map(x=>horizon(x)));
const after=await balances(),accountingAfter=await buyerClient.getAccounting();
assert.equal(after.buyer-before.buyer,-2n*amount);
assert.equal(after.agent,before.agent);
assert.equal(after.protocol,before.protocol);
assert.equal(after.provider-before.provider,2n*(amount-amount*200n/10000n));
assert.equal(after.treasury-before.treasury,2n*(amount*200n/10000n));
assert.deepEqual(accountingAfter,accountingBefore);
record.stage='BOTH_SETTLED';record.settlementHashes=hashes;record.settlementLedgers=settlements.map(x=>x.ledger);
record.balanceAfter=after;record.accountingAfter=accountingAfter;record.telemetry=reports;
record.network='Stellar Testnet';record.passed=true;save();
console.log(JSON.stringify({jobIds:record.jobIds,fundingHashes:record.fundingHashes,settlementHashes:hashes,initialStatuses:record.initialStatuses,passed:true}));
process.exit(0);
