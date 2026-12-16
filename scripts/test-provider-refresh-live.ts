import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import postgres from 'postgres';
import {Account,Address,Contract,TransactionBuilder,rpc,scValToNative,type Transaction} from '@stellar/stellar-sdk';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {deployment} from './protocol-lib.js';
import {identity,json,SAC} from './testnet-lib.mjs';

const url=process.env.DATABASE_URL;
if(!url||new URL(url).pathname!=='/neondb')throw new Error('HOSTED_DATABASE_URL_REQUIRED');
const sql=postgres(url,{max:2,idle_timeout:5,connect_timeout:10,prepare:false});
const path='docs/evidence/provider-refresh-v3-live.json';
const record:Record<string,any>=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):{};
const save=()=>json(path,record);
const buyer=identity('buyer'),provider=identity('provider');
const client=new BlindSignalClient(deployment,{publicKey:buyer.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async xdr=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(buyer);return tx.toXDR();}});
await client.verifyDeployment();
async function balance(address:string){
  const source=await client.server.getAccount(buyer.publicKey());
  const tx=new TransactionBuilder(new Account(buyer.publicKey(),source.sequenceNumber()),{fee:'1000',networkPassphrase:deployment.networkPassphrase})
    .addOperation(new Contract(SAC).call('balance',Address.fromString(address).toScVal())).setTimeout(180).build();
  const sim=await client.server.simulateTransaction(tx);assert(rpc.Api.isSimulationSuccess(sim));
  return scValToNative(sim.result.retval) as bigint;
}
const config=await client.getConfig();
async function balances(){return {buyer:await balance(buyer.publicKey()),protocol:await balance(deployment.protocolId),provider:await balance(provider.publicKey()),treasury:await balance(config.treasury)};}
async function horizon(hash:string){
  const response=await fetch(`${deployment.horizonUrl}/transactions/${hash}`,{signal:AbortSignal.timeout(15000)});
  assert.equal(response.status,200);const tx=await response.json() as {successful:boolean;ledger:number};
  assert.equal(tx.successful,true);return {hash,ledger:tx.ledger};
}
if(record.passed){
  await horizon(record.fundingHash);await horizon(record.settlementHash);
  const [lease]=await sql`SELECT count(*) AS count FROM worker_leases WHERE deployment_id=${deployment.deploymentId} AND operation='provider-prove'`;
  assert.equal(Number(lease.count),0,'completed proving lease must be released');
  record.leaseReleased=true;save();
  console.log(JSON.stringify({reconciled:true,jobId:record.jobId,leaseReleased:true,passed:true}));await sql.end();process.exit(0);
}
let watching=true,leaseObserved=false,maxConcurrentLeases=0;
const watch=(async()=>{while(watching){
  const [row]=await sql`SELECT count(*) AS count FROM worker_leases WHERE deployment_id=${deployment.deploymentId} AND operation='provider-prove' AND expires_at>now()`;
  const count=Number(row.count);maxConcurrentLeases=Math.max(maxConcurrentLeases,count);if(count>0)leaseObserved=true;
  await new Promise(resolve=>setTimeout(resolve,250));
}})();
try{
  if(!record.balanceBefore){record.balanceBefore=await balances();record.accountingBefore=await client.getAccounting();save();}
  let jobId:bigint;
  if(record.fundingHash){const tx=await client.server.getTransaction(record.fundingHash);assert.equal(tx.status,'SUCCESS');jobId=client.abi.spec.funcResToNative('create_direct_job',tx.returnValue!) as bigint;}
  else{
    const {expiresAt,fee,payout,asOfLedger,...quote}=await client.quote(1n,500n);
    assert.equal(quote.snapshot_version,3n,'hosted purchase must bind refreshed snapshot v3');
    const funded=await client.mutate<bigint>('create_direct_job',{buyer:buyer.publicKey(),quote},hash=>{record.fundingHash=hash;record.stage='FUNDING_SIGNED_UNRESOLVED';save();});
    assert.equal(funded.status,'SUCCESS');jobId=funded.result;
  }
  record.jobId=String(jobId);record.snapshotVersion='3';record.serviceId='1';record.stage='FUNDED';save();
  let job=await client.getJob(jobId);
  for(let attempt=0;attempt<90&&job.status===1;attempt++){
    await new Promise(resolve=>setTimeout(resolve,2000));job=await client.getJob(jobId);
  }
  assert.equal(job.status,2,'lease-enabled daemon must settle the job');
  const [row]=await sql`SELECT tx_hash,status FROM provider_submissions WHERE deployment_id=${deployment.deploymentId} AND job_id=${String(jobId)}`;
  assert.equal(row?.status,'CONFIRMED');assert.match(row.tx_hash,/^[0-9a-f]{64}$/);
  const funded=await horizon(record.fundingHash),settled=await horizon(row.tx_hash);
  assert(settled.ledger>funded.ledger);
  const after=await balances(),accountingAfter=await client.getAccounting();
  const before=Object.fromEntries(Object.entries(record.balanceBefore).map(([k,v])=>[k,BigInt(v as string)])) as Record<string,bigint>;
  assert.equal(after.buyer-before.buyer,-5_000_000n);
  assert.equal(after.protocol,before.protocol);
  assert.equal(after.provider-before.provider,4_900_000n);
  assert.equal(after.treasury-before.treasury,100_000n);
  assert.equal(accountingAfter.available,BigInt(record.accountingBefore.available));
  assert.equal(accountingAfter.pending,BigInt(record.accountingBefore.pending));
  record.settlementHash=row.tx_hash;record.fundingLedger=funded.ledger;record.settlementLedger=settled.ledger;
  record.balanceAfter=after;record.accountingAfter=accountingAfter;record.stage='SETTLED';save();
}finally{watching=false;await watch;await sql.end();}
assert(leaseObserved,'live provider proof lease must be observed');
assert.equal(maxConcurrentLeases,1);
record.leaseObserved=leaseObserved;record.maxConcurrentLeases=maxConcurrentLeases;record.network='Stellar Testnet';record.passed=true;save();
console.log(JSON.stringify({jobId:record.jobId,fundingHash:record.fundingHash,settlementHash:record.settlementHash,leaseObserved,maxConcurrentLeases,passed:true}));
process.exit(0);
