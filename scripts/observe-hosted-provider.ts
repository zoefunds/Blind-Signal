import assert from 'node:assert/strict';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import manifest from '../deployments/testnet.json' with {type:'json'};

const args=new Map<string,string>();
for(let i=2;i<process.argv.length;i+=2){
 const flag=process.argv[i],value=process.argv[i+1];
 if(!['--job','--funding','--settlement','--before-buyer','--before-provider','--before-treasury'].includes(flag)||!value||args.has(flag))throw new Error('OBSERVE_ARGUMENT_INVALID');
 args.set(flag,value);
}
const required=(flag:string)=>{const value=args.get(flag);if(!value)throw new Error(`OBSERVE_ARGUMENT_REQUIRED:${flag}`);return value;};
const jobId=required('--job');
const fundingHash=required('--funding'),settlementHash=required('--settlement');
if(!/^[1-9][0-9]*$/.test(jobId)||![fundingHash,settlementHash].every(value=>/^[a-f0-9]{64}$/.test(value))||fundingHash===settlementHash)throw new Error('OBSERVE_ARGUMENT_INVALID');
const client=new BlindSignalClient(manifest);
await client.verifyDeployment();
const job=await client.getJob(BigInt(jobId));
assert.equal(job.status,2,'JOB_NOT_SETTLED');
assert.equal(job.terms.asset,manifest.asset.sac,'ASSET_MISMATCH');
assert.equal(job.terms.treasury,manifest.treasury,'TREASURY_MISMATCH');
assert.equal(job.terms.price,job.terms.payout+job.terms.fee,'JOB_ACCOUNTING_MISMATCH');

async function horizonTransaction(hash:string,source:string){
 const response=await fetch(`${manifest.horizonUrl}/transactions/${hash}`,{signal:AbortSignal.timeout(30000)});
 assert.equal(response.status,200,`TX_UNAVAILABLE:${hash}`);
 const tx=await response.json() as {successful:boolean;ledger:number;source_account:string};
 assert.equal(tx.successful,true,`TX_FAILED:${hash}`);
 assert.equal(tx.source_account,source,`TX_SOURCE_MISMATCH:${hash}`);
 return tx.ledger;
}
const fundingLedger=await horizonTransaction(fundingHash,job.terms.buyer);
const settlementLedger=await horizonTransaction(settlementHash,job.terms.provider);
assert(fundingLedger<settlementLedger,'TX_LEDGER_ORDER_INVALID');
type HorizonEffect={type:string;amount?:string;account?:string;contract?:string;asset_code?:string;asset_issuer?:string};
async function officialEffects(hash:string){
 const response=await fetch(`${manifest.horizonUrl}/transactions/${hash}/effects?limit=200`,{signal:AbortSignal.timeout(30000)});
 assert.equal(response.status,200,`EFFECTS_UNAVAILABLE:${hash}`);
 const body=await response.json() as {_embedded:{records:HorizonEffect[]}};
 return body._embedded.records.filter(row=>row.asset_code===manifest.asset.code&&row.asset_issuer===manifest.asset.issuer);
}
const fundingEffects=await officialEffects(fundingHash),settlementEffects=await officialEffects(settlementHash);
const hasEffect=(rows:HorizonEffect[],type:string,amount:string,address:string,kind:'account'|'contract')=>rows.some(row=>row.type===type&&row.amount===amount&&row[kind]===address);
const displayAtomic=(value:bigint)=>`${value/10000000n}.${(value%10000000n).toString().padStart(7,'0')}`;
const price=displayAtomic(job.terms.price),payout=displayAtomic(job.terms.payout),fee=displayAtomic(job.terms.fee);
assert(hasEffect(fundingEffects,'account_debited',price,job.terms.buyer,'account'),'BUYER_DEBIT_MISSING');
assert(hasEffect(fundingEffects,'contract_credited',price,manifest.protocolId,'contract'),'ESCROW_CREDIT_MISSING');
assert(hasEffect(settlementEffects,'contract_debited',payout,manifest.protocolId,'contract'),'PROVIDER_ESCROW_DEBIT_MISSING');
assert(hasEffect(settlementEffects,'account_credited',payout,job.terms.provider,'account'),'PROVIDER_CREDIT_MISSING');
if(job.terms.fee>0n){
 assert(hasEffect(settlementEffects,'contract_debited',fee,manifest.protocolId,'contract'),'FEE_ESCROW_DEBIT_MISSING');
 assert(hasEffect(settlementEffects,'account_credited',fee,manifest.treasury,'account'),'TREASURY_CREDIT_MISSING');
}

type PublicReceipt={data:{transactions:{tx_hash:string;data:{data:{kind:string}}}[]}};
type PublicProof={data:{bundle:{proofHex:string;signalsHex:string[];vkHash:string}}};
async function indexed<T>(path:string):Promise<T>{
 for(let attempt=0;attempt<12;attempt++){
  const response=await fetch(`https://blind-signal-api.vercel.app${path}`,{signal:AbortSignal.timeout(30000),cache:'no-store'});
  if(response.ok)return await response.json() as T;
  if(response.status!==404)throw new Error(`INDEX_READ_FAILED:${response.status}`);
  if(attempt===11)throw new Error('INDEX_NOT_READY');
  await new Promise(resolve=>setTimeout(resolve,3000));
 }
 throw new Error('INDEX_NOT_READY');
}
const [receiptRow,proofRow]=await Promise.all([
 indexed<PublicReceipt>(`/v1/jobs/${jobId}/receipt`),
 indexed<PublicProof>(`/v1/jobs/${jobId}/proof`),
]);
assert(receiptRow.data.transactions.some(tx=>tx.tx_hash===fundingHash&&tx.data.data.kind==='job_funded'),'FUNDING_EVENT_MISMATCH');
assert(receiptRow.data.transactions.some(tx=>tx.tx_hash===settlementHash&&tx.data.data.kind==='settled'),'SETTLEMENT_EVENT_MISMATCH');
const verified=await client.verifyReceipt(BigInt(jobId),proofRow.data.bundle);
assert.equal(verified.proofVerifiedOnChain,true,'CHAIN_PROOF_NOT_VERIFIED');
assert.equal(verified.publicBundleVerified,true,'PUBLIC_PROOF_NOT_VERIFIED');

const atomic=(value:string)=>{
 if(!/^(0|[1-9][0-9]*)\.[0-9]{7}$/.test(value))throw new Error('BALANCE_FORMAT_INVALID');
 const [whole,fraction]=value.split('.');return BigInt(whole)*10000000n+BigInt(fraction);
};
const beforeFlags={'buyer':'--before-buyer','provider':'--before-provider','treasury':'--before-treasury'} as const;
const addresses={buyer:job.terms.buyer,provider:job.terms.provider,treasury:manifest.treasury};
const balances:Record<string,{address:string;beforeAtomic:string|null;afterAtomic:string;deltaAtomic:string|null}>={};
for(const [role,address] of Object.entries(addresses)){
 const response=await fetch(`${manifest.horizonUrl}/accounts/${address}`,{signal:AbortSignal.timeout(30000)});
 assert.equal(response.status,200,`ACCOUNT_UNAVAILABLE:${role}`);
 const account=await response.json() as {balances:{asset_code?:string;asset_issuer?:string;balance:string}[]};
 const asset=account.balances.find(row=>row.asset_code===manifest.asset.code&&row.asset_issuer===manifest.asset.issuer);
 assert(asset,`OFFICIAL_USDC_TRUSTLINE_MISSING:${role}`);
 const after=atomic(asset.balance),beforeText=args.get(beforeFlags[role as keyof typeof beforeFlags]);
 const before=beforeText?atomic(beforeText):null;
 const expected=role==='buyer'?-job.terms.price:role==='provider'?job.terms.payout:job.terms.fee;
 if(before!==null)assert.equal(after-before,expected,`USDC_DELTA_MISMATCH:${role}`);
 balances[role]={address,beforeAtomic:before?.toString()??null,afterAtomic:after.toString(),deltaAtomic:before!==null?(after-before).toString():null};
}
console.log(JSON.stringify({network:'Stellar Testnet',deploymentId:manifest.deploymentId,jobId,fundingHash,fundingLedger,settlementHash,settlementLedger,serviceId:String(job.terms.service_id),snapshotVersion:String(job.terms.snapshot.data.version),priceAtomic:String(job.terms.price),payoutAtomic:String(job.terms.payout),feeAtomic:String(job.terms.fee),answer:job.answer,proofDigest:Buffer.from(job.proof_digest!).toString('hex'),proofVerifiedOnChain:true,publicBundleVerified:true,officialAssetEffects:{buyerDebit:price,escrowCredit:price,providerCredit:payout,treasuryCredit:fee},balances,mode:'READ_ONLY_NO_SIGNING_OR_BROADCAST',passed:true}));
