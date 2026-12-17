import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import manifest from '../deployments/testnet.json' with {type:'json'};

const jobId=45n;
const fundingHash='5fc431a3ce93e395517c90f1f1742af00479d375c85753f7e25c87ce30ceba7f';
const refundHash='76acc6ec1e9a4093290ba6473e6234682f9da092f5f16761ee02f086ac542c44';
const client=new BlindSignalClient(manifest);
await client.verifyDeployment();
const job=await client.getJob(jobId);
assert.equal(job.status,3);
assert.equal(job.terms.price,5_000_000n);
async function tx(hash){
  const response=await fetch(`${manifest.horizonUrl}/transactions/${hash}`,{signal:AbortSignal.timeout(15_000)});
  assert.equal(response.status,200);
  const row=await response.json();
  assert.equal(row.hash,hash);assert.equal(row.successful,true);assert.equal(row.source_account,job.terms.buyer);
  return {hash,ledger:row.ledger,createdAt:row.created_at,sourceAccount:row.source_account,feeChargedStroops:String(row.fee_charged)};
}
const funding=await tx(fundingHash),refund=await tx(refundHash);
assert(refund.ledger>funding.ledger);
const telemetryResponse=await fetch(`https://blind-signal-api.vercel.app/v1/jobs/${jobId}/telemetry`,{signal:AbortSignal.timeout(15_000)});
assert.equal(telemetryResponse.status,200);
const telemetry=await telemetryResponse.json();
assert.equal(telemetry.source,'PROVIDER_REPORTED');
const evidence={observedAtUtc:new Date().toISOString(),network:'Stellar Testnet',deploymentId:manifest.deploymentId,
  jobId:String(jobId),serviceId:String(job.terms.service_id),snapshotVersion:String(job.terms.snapshot.data.version),
  terminalStatus:'REFUNDED',priceAtomic:String(job.terms.price),originalBuyer:job.terms.buyer,funding,refund,
  providerTelemetryStage:telemetry.stage,providerTelemetrySource:telemetry.source,
  diagnosedCause:'Rotation metadata was passed as an undeclared Circom input signal; the regression test reproduces the rejection with synthetic data.',
  failedProviderDeployment:'dpl_Ck1wi1ov18bgR6MB6UPVbB9CdPME',
  limitations:['The local Testnet buyer signed both funding and refund; no installed browser wallet approved either transaction.','Provider telemetry is self-reported; the funded and refunded contract states and both transactions were independently checked.'],passed:true};
writeFileSync('docs/evidence/provider-continuity-failure-2026-12-17.json',JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify({jobId:String(jobId),funding:funding.hash,refund:refund.hash,status:evidence.terminalStatus,passed:true}));
