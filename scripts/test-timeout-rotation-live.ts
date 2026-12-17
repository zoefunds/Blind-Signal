import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {Horizon} from '@stellar/stellar-sdk';
import postgres from 'postgres';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {openPrivate} from './testnet-lib.mjs';
import {snapshotForVersion} from '../apps/provider/src/snapshot-rotation.ts';
import manifest from '../deployments/testnet.json' with {type:'json'};

const sql=postgres(process.env.DATABASE_URL!,{prepare:false,max:1});
const client=new BlindSignalClient(manifest);
const horizon=new Horizon.Server(manifest.horizonUrl);
const buyer='GA4B4MIYIDM3D5YYM2O3JHJGKLF32Y6BM7DHOOGRGWAJ4VYGB7QIFBZY';
const fundHash='173e4ecd1a8a7ba06caffc1f3c3a053ffb028595df6b75c928aa64586108c8a2';
const refundHash='069f6e022b885e758b5065e175e33adaf960c042e25520ba8bfc9172ca49cc49';
async function confirmed(hash:string){
 const rpc=await client.server.getTransaction(hash);assert.equal(rpc.status,'SUCCESS');
 const response=await fetch(`${manifest.horizonUrl}/transactions/${hash}`,{signal:AbortSignal.timeout(15000)});assert.equal(response.status,200);
 const tx=await response.json() as {hash:string;ledger:number;successful:boolean};
 assert.equal(tx.hash,hash);assert.equal(tx.ledger,rpc.ledger);assert.equal(tx.successful,true);
 return rpc.ledger;
}
try{
 await client.verifyDeployment();
 const ledger=await client.ledger();
 const [submission]=await sql`SELECT root,tx_hash,status,attempts FROM provider_snapshot_submissions WHERE deployment_id=${manifest.deploymentId} AND service_id='3' AND snapshot_version='5'`;
 assert.equal(submission?.status,'CONFIRMED');assert.equal(submission.attempts,1);
 const refreshLedger=await confirmed(submission.tx_hash);
 const service=await client.getService(3n);assert.equal(service.latest,5n);
 const snapshot=await client.getSnapshot(3n,5n);
 const root=BigInt('0x'+Buffer.from(snapshot.data.root).toString('hex')).toString();
 const base=openPrivate('private/timeout-snapshot-v4.enc.json');
 const reconstructed=await snapshotForVersion({'4':base},5n,manifest.deploymentId,3n);
 assert.equal(root,reconstructed.root);assert.equal(root,submission.root);
 const quote=await client.quote(3n,500n);assert.equal(quote.snapshot_version,5n);
 const job=await client.getJob(44n);assert.equal(job.status,3);assert.equal(job.terms.snapshot.data.version,5n);
 assert.equal(job.terms.buyer,buyer);assert.equal(job.terms.price,5_000_000n);
 assert.equal(job.proof_digest,null);assert.equal(job.answer,null);
 const [telemetry]=await sql`SELECT stage FROM provider_job_telemetry WHERE deployment_id=${manifest.deploymentId} AND job_id='44'`;
 assert.equal(telemetry,undefined,'timeout-only job must not enter provider proving');
 const fundLedger=await confirmed(fundHash),refundLedger=await confirmed(refundHash);
 const account=await horizon.loadAccount(buyer);
 const line=account.balances.find(balance=>'asset_code' in balance&&balance.asset_code===manifest.asset.code&&balance.asset_issuer===manifest.asset.issuer);
 assert.ok(line);assert.equal(line.balance,'25.0000000');
 const accounting=await client.getAccounting();assert.equal(accounting.pending,0n);
 const evidence={observedAtUtc:new Date().toISOString(),network:'Stellar Testnet',deploymentId:manifest.deploymentId,asset:manifest.asset,serviceId:'3',snapshotVersion:'5',refreshHash:submission.tx_hash,refreshLedger,refreshAttempts:submission.attempts,rootMatchesPrivateReconstruction:true,quoteUsesVersion5:true,remainingFreshSeconds:String(snapshot.data.observed_at+service.terms.max_age-ledger.timestamp),jobId:'44',jobStatus:'REFUNDED',proofDigest:null,providerTelemetry:null,priceAtomic:String(job.terms.price),fundHash,fundLedger,refundHash,refundLedger,originalBuyer:buyer,buyerUsdcAfterRefund:line.balance,protocolPendingAtomic:String(accounting.pending),asOfLedger:ledger.sequence,allTransactionsHorizonConfirmed:true,passed:true,limitations:['The buyer used an ignored local Testnet CLI identity, not an installed browser wallet.','The temporary early-refresh setting was used to exercise publication immediately; the normal six-hour setting was restored for the final deployment.']};
 writeFileSync('docs/evidence/timeout-rotation-2026-12-17.json',JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify({passed:true,serviceId:'3',jobId:'44',asOfLedger:ledger.sequence}));
}finally{await sql.end();}
