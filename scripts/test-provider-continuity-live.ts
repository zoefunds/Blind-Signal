import assert from 'node:assert/strict';
import {existsSync,readFileSync,openSync,writeSync,fsyncSync,closeSync,renameSync} from 'node:fs';
import {Address,TransactionBuilder,type Transaction} from '@stellar/stellar-sdk';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {deployment} from './protocol-lib.js';
import {identity,json,nativeToScVal,read,SAC} from './testnet-lib.mjs';

// A single resumable, real Testnet purchase. The ignored state records the signed
// hash before broadcast; an ambiguous result never creates a replacement job.
const runId=process.argv[2];
if(!runId||!/^[a-z0-9-]{1,48}$/.test(runId))throw new Error('RUN_ID_REQUIRED');
const statePath=`private/provider-continuity-${runId}.json`;
const evidencePath=`docs/evidence/provider-continuity-${runId}.json`;
const state:Record<string,string>=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')):{};
const save=()=>{const temp=`${statePath}.tmp`,fd=openSync(temp,'w',0o600);try{writeSync(fd,JSON.stringify(state,null,2)+'\n');fsyncSync(fd);}finally{closeSync(fd);}renameSync(temp,statePath);};
const buyer=identity('buyer');
const client=new BlindSignalClient(deployment,{
  publicKey:buyer.publicKey(),networkPassphrase:deployment.networkPassphrase,
  signTransaction:async xdr=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(buyer);return tx.toXDR();},
});
await client.verifyDeployment();
assert.equal(deployment.network,'testnet');
assert.equal(deployment.asset.code,'USDC');
assert.equal(deployment.asset.issuer,'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5');

async function confirmed(hash:string,source:string){
  const response=await fetch(`${deployment.horizonUrl}/transactions/${hash}`,{signal:AbortSignal.timeout(15_000)});
  assert.equal(response.status,200,`Horizon transaction ${hash}`);
  const tx=await response.json() as {hash:string;successful:boolean;source_account:string;ledger:number;fee_charged:string;created_at:string};
  assert.equal(tx.hash,hash);assert.equal(tx.successful,true);assert.equal(tx.source_account,source);
  return {hash,ledger:tx.ledger,createdAt:tx.created_at,sourceAccount:tx.source_account,feeChargedStroops:tx.fee_charged};
}
async function rpcFunding(hash:string){
  const tx=await client.server.getTransaction(hash);
  if(tx.status==='NOT_FOUND')throw new Error(`PRIOR_HASH_UNRESOLVED_NO_NEW_FUNDING:${hash}`);
  if(tx.status==='FAILED')throw new Error(`PRIOR_HASH_CONFIRMED_FAILED:${hash}`);
  if(tx.status!=='SUCCESS')throw new Error(`PRIOR_HASH_PENDING_NO_NEW_FUNDING:${hash}`);
  return client.abi.spec.funcResToNative('create_direct_job',tx.returnValue!) as bigint;
}

let id:bigint;
if(state.fundingHash){id=await rpcFunding(state.fundingHash);}
else{
  const balance=await read(buyer,SAC,'balance',[nativeToScVal(Address.fromString(buyer.publicKey()))]) as bigint;
  assert(balance>=5_000_000n,'Official Testnet USDC buyer balance below 0.50');
  const {expiresAt:_expiresAt,fee:_fee,payout:_payout,asOfLedger:_asOfLedger,...quote}=await client.quote(1n,500n);
  assert.equal(quote.price,5_000_000n);
  const funded=await client.createDirectJob(quote,(hash)=>{state.fundingHash=hash;save();});
  if(funded.status!=='SUCCESS')throw new Error(`FUNDING_PENDING_NO_NEW_JOB:${funded.hash}`);
  id=funded.result;
}
state.jobId=String(id);save();
let job=await client.getJob(id);
for(let attempt=0;attempt<120&&job.status===1;attempt++){
  await new Promise(resolve=>setTimeout(resolve,2000));
  job=await client.getJob(id);
}
if(job.status!==2)throw new Error(`PROVIDER_NOT_SETTLED_YET:${id}:${job.status}`);
assert.equal(job.terms.buyer,buyer.publicKey());
assert.equal(job.terms.price,5_000_000n);

let proofResponse:Response|null=null;
for(let attempt=0;attempt<45;attempt++){
  proofResponse=await fetch(`https://blind-signal-api.vercel.app/v1/jobs/${id}/proof`,{signal:AbortSignal.timeout(15_000)});
  if(proofResponse.status===200)break;
  assert.equal(proofResponse.status,404,'Unexpected proof API response');
  await new Promise(resolve=>setTimeout(resolve,2000));
}
assert.equal(proofResponse?.status,200,'Confirmed proof missing from public API');
const proof=(await proofResponse!.json()).data as {job_id:string;tx_hash:string;digest:string;bundle:Parameters<typeof client.verifyReceipt>[1]};
assert.equal(proof.job_id,String(id));
const receipt=await client.verifyReceipt(id,proof.bundle);
assert.equal(receipt.proofVerifiedOnChain,true);
assert.equal(receipt.publicBundleVerified,true);
const funding=await confirmed(state.fundingHash,buyer.publicKey());
const settlement=await confirmed(proof.tx_hash,job.terms.provider);
assert(settlement.ledger>funding.ledger);
const evidence={observedAtUtc:new Date().toISOString(),network:'Stellar Testnet',deploymentId:deployment.deploymentId,
  asset:deployment.asset,jobId:String(id),serviceId:String(job.terms.service_id),snapshotVersion:String(job.terms.snapshot.data.version),
  priceAtomic:String(job.terms.price),providerPayoutAtomic:String(job.terms.price-BigInt(job.terms.price)*BigInt(deployment.feeBps)/10_000n),
  protocolFeeAtomic:String(BigInt(job.terms.price)*BigInt(deployment.feeBps)/10_000n),answer:job.answer,
  proofDigest:Buffer.from(job.proof_digest!).toString('hex'),funding,settlement,
  chainTerminal:receipt.chainTerminal,publicBundleVerified:receipt.publicBundleVerified,proofVerifiedOnChain:receipt.proofVerifiedOnChain,
  limitations:['The purchase was signed by an ignored local Testnet CLI identity, not an installed browser wallet.','The provider uses synthetic, self-attested records.'],passed:true};
if(existsSync(evidencePath)){
  const previous=JSON.parse(readFileSync(evidencePath,'utf8'));
  if(previous.passed)assert.equal(previous.jobId,String(id),'EVIDENCE_JOB_MISMATCH');
  else json(evidencePath,evidence);
}else json(evidencePath,evidence);
console.log(JSON.stringify({jobId:String(id),funding:funding.hash,settlement:settlement.hash,passed:true}));
