import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {Horizon} from '@stellar/stellar-sdk';
import postgres from 'postgres';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {openPrivate} from './testnet-lib.mjs';
import {snapshotForVersion} from '../apps/provider/src/snapshot-rotation.ts';
import manifest from '../deployments/testnet.json' with {type:'json'};

const databaseUrl=process.env.DATABASE_URL;
if(!databaseUrl)throw new Error('DATABASE_URL_REQUIRED');
const sql=postgres(databaseUrl,{prepare:false,max:1});
const client=new BlindSignalClient(manifest);
const horizon=new Horizon.Server(manifest.horizonUrl);
const buyer='GA4B4MIYIDM3D5YYM2O3JHJGKLF32Y6BM7DHOOGRGWAJ4VYGB7QIFBZY';
const provider='GALCPA72FM57TDXEMPWJMZD2TEBCV42KHNDVSJFYBQRJVIQHMLERQCVH';
const cases=[
 {serviceId:1n,key:'inventory',jobId:42n,threshold:500n,fundHash:'e3ba506a3e631f56f671cd191d0d2a902b93754915b96516739953da7b5f1774',settleHash:'70ec1f9f7fe679dcdab6db54fca989b1ebc505659e0cf4e324eed18b3e9f18ae'},
 {serviceId:2n,key:'revenue',jobId:43n,threshold:500000n,fundHash:'6ce6e3a94af5f315667a0562e74d71e85a025ddc137d767c888609ed7c78ffc4',settleHash:'6f81c35c35d2612d348e2e26479a1782d6f027eb5918c2507599c759eac160ea'},
] as const;
async function horizonConfirmed(hash:string,ledger:number){
 const response=await fetch(`${manifest.horizonUrl}/transactions/${hash}`,{signal:AbortSignal.timeout(15000)});
 assert.equal(response.status,200);
 const transaction=await response.json() as {successful:boolean;ledger:number;hash:string};
 assert.equal(transaction.hash,hash);assert.equal(transaction.ledger,ledger);assert.equal(transaction.successful,true);
}
const evidence:any={observedAtUtc:new Date().toISOString(),network:'Stellar Testnet',deploymentId:manifest.deploymentId,asset:manifest.asset,services:[],jobs:[],accountBalancesTestUsdc:{},limitations:['Private base snapshots and salts were read only from ignored local encrypted storage; no private values are included in this public evidence.','The two purchases were signed by an ignored local Testnet CLI identity, not an installed browser wallet.','The timeout-only service still follows the documented operator refresh procedure.']};
try{
 await client.verifyDeployment();
 const ledger=await client.ledger();evidence.asOfLedger=ledger.sequence;
 for(const item of cases){
  const [row]=await sql`SELECT root,tx_hash,status,attempts FROM provider_snapshot_submissions WHERE deployment_id=${manifest.deploymentId} AND service_id=${String(item.serviceId)} AND snapshot_version='4'`;
  assert.equal(row?.status,'CONFIRMED');assert.equal(row.attempts,1);
  const refreshTx=await client.server.getTransaction(row.tx_hash);assert.equal(refreshTx.status,'SUCCESS');
  await horizonConfirmed(row.tx_hash,refreshTx.ledger);
  const service=await client.getService(item.serviceId);assert.equal(service.latest,4n);
  const snapshot=await client.getSnapshot(item.serviceId,4n);
  const base=openPrivate(`private/${item.key}-snapshot-v3.enc.json`);
  const derived=await snapshotForVersion({'3':base},4n,manifest.deploymentId,item.serviceId);
  const chainRoot=BigInt('0x'+Buffer.from(snapshot.data.root).toString('hex')).toString();
  assert.equal(chainRoot,derived.root);assert.equal(chainRoot,row.root);
  const quote=await client.quote(item.serviceId,item.threshold);assert.equal(quote.snapshot_version,4n);
  evidence.services.push({id:String(item.serviceId),template:item.key,version:'4',refreshHash:row.tx_hash,refreshLedger:refreshTx.ledger,horizonConfirmed:true,rootMatchesPrivateReconstruction:true,quoteUsesVersion4:true,remainingFreshSeconds:String(snapshot.data.observed_at+service.terms.max_age-ledger.timestamp),attempts:row.attempts});
  const job=await client.getJob(item.jobId);
  assert.equal(job.status,2);assert.equal(job.terms.snapshot.data.version,4n);assert.equal(job.terms.service_id,item.serviceId);assert.equal(job.terms.threshold,item.threshold);
  assert.equal(Buffer.from(job.terms.snapshot.data.root).toString('hex'),Buffer.from(snapshot.data.root).toString('hex'));
  const fundTx=await client.server.getTransaction(item.fundHash),settleTx=await client.server.getTransaction(item.settleHash);
  assert.equal(fundTx.status,'SUCCESS');assert.equal(settleTx.status,'SUCCESS');
  await horizonConfirmed(item.fundHash,fundTx.ledger);await horizonConfirmed(item.settleHash,settleTx.ledger);
  const response=await fetch(`https://blind-signal-api.vercel.app/v1/jobs/${item.jobId}/proof`,{signal:AbortSignal.timeout(15000)});assert.equal(response.status,200);
  const proof=await response.json() as {data:{bundle:{proofHex:string;signalsHex:string[];vkHash:string}}};
  const receipt=await client.verifyReceipt(item.jobId,proof.data.bundle);assert.equal(receipt.publicBundleVerified,true);
  evidence.jobs.push({id:String(item.jobId),serviceId:String(item.serviceId),snapshotVersion:'4',answer:job.answer,priceAtomic:String(job.terms.price),feeAtomic:String(job.terms.fee),payoutAtomic:String(job.terms.payout),fundHash:item.fundHash,fundLedger:fundTx.ledger,settleHash:item.settleHash,settleLedger:settleTx.ledger,proofDigest:Buffer.from(job.proof_digest!).toString('hex'),publicBundleVerified:true,proofVerifiedOnChain:true,horizonConfirmed:true});
 }
 for(const [name,address] of [['buyer',buyer],['provider',provider],['treasury',manifest.treasury]]){
  const account=await horizon.loadAccount(address);
  const line=account.balances.find(balance=>'asset_code' in balance&&balance.asset_code===manifest.asset.code&&balance.asset_issuer===manifest.asset.issuer);
  assert.ok(line);
  evidence.accountBalancesTestUsdc[name]=line.balance;
 }
 const accounting=await client.getAccounting();assert.equal(accounting.pending,0n);
 evidence.accounting={availableAtomic:String(accounting.available),pendingAtomic:String(accounting.pending)};
 evidence.passed=true;
 writeFileSync('docs/evidence/provider-auto-rotation-2026-12-17.json',JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify({passed:true,services:evidence.services.map((x:any)=>x.id),jobs:evidence.jobs.map((x:any)=>x.id),asOfLedger:evidence.asOfLedger}));
}finally{await sql.end();}
