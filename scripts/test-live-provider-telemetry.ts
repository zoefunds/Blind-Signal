import assert from 'node:assert/strict';
import {existsSync,readFileSync,openSync,writeSync,fsyncSync,closeSync,renameSync} from 'node:fs';
import {TransactionBuilder,type Transaction} from '@stellar/stellar-sdk';
import {chromium} from '@playwright/test';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {deployment} from './protocol-lib.js';
import {identity,json} from './testnet-lib.mjs';

const path='docs/evidence/provider-job-telemetry.json';
const statePath='private/provider-job-telemetry-intent.json';
function saveIntent(state:{fundingHash:string;signedXdr?:string}){
  const temp=`${statePath}.tmp`,fd=openSync(temp,'w',0o600);
  try{writeSync(fd,JSON.stringify(state,null,2)+'\n');fsyncSync(fd);}finally{closeSync(fd);}
  renameSync(temp,statePath);
}
const buyer=identity('buyer');
const client=new BlindSignalClient(deployment,{publicKey:buyer.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async xdr=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(buyer);return tx.toXDR();}});
await client.verifyDeployment();
let fundingHash:string,jobId:bigint;
const existingEvidence=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):null;
const prior=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')):existingEvidence;
if(prior?.fundingHash){
  if(!existsSync(statePath))saveIntent({fundingHash:prior.fundingHash});
  fundingHash=prior.fundingHash;
  const tx=await client.server.getTransaction(fundingHash);
  if(tx.status!=='SUCCESS')throw new Error(`FUNDING_RECONCILIATION_REQUIRED:${fundingHash}:${tx.status}`);
  jobId=client.abi.spec.funcResToNative('create_direct_job',tx.returnValue!) as bigint;
}else{
  const {expiresAt,fee,payout,asOfLedger,...quote}=await client.quote(1n,500n);
  const result=await client.createDirectJob(quote,(hash,signedXdr)=>saveIntent({fundingHash:hash,signedXdr}));
  if(result.status!=='SUCCESS')throw new Error(`FUNDING_RECONCILIATION_REQUIRED:${result.hash}:${result.status}`);
  jobId=result.result;fundingHash=result.hash;
}
const reports:{stage:string;fresh:boolean;updatedAt:string|null;txHash:string|null}[]=[];
let settled=false;
for(let attempt=0;attempt<60;attempt++){
  const response=await fetch(`https://blind-signal-api.vercel.app/v1/jobs/${jobId}/telemetry`,{signal:AbortSignal.timeout(15000)});
  assert.equal(response.status,200);
  const report=await response.json() as {source:string;stage:string|null;fresh:boolean;updatedAt:string|null;txHash:string|null};
  assert.equal(report.source,'PROVIDER_REPORTED');
  if(report.stage&&!reports.some(r=>r.stage===report.stage&&r.updatedAt===report.updatedAt))reports.push({stage:report.stage,fresh:report.fresh,updatedAt:report.updatedAt,txHash:report.txHash});
  if(attempt%3===0){const job=await client.getJob(jobId);if(job.status===2){settled=true;break;}if(job.status===3)throw new Error('JOB_REFUNDED_WITHOUT_SETTLEMENT');}
  await new Promise(resolve=>setTimeout(resolve,2000));
}
assert(settled,'hosted provider did not settle within the observation window');
const finalReport=await (await fetch(`https://blind-signal-api.vercel.app/v1/jobs/${jobId}/telemetry`)).json() as {source:string;stage:string;fresh:boolean;txHash:string;updatedAt:string};
assert.equal(finalReport.stage,'SETTLEMENT_CONFIRMED');
assert.equal(finalReport.source,'PROVIDER_REPORTED');
assert(finalReport.txHash);
const receiptResponse=await fetch(`https://blind-signal-api.vercel.app/v1/jobs/${jobId}/receipt`);
assert.equal(receiptResponse.status,200);
const receipt=(await receiptResponse.json()).data;
assert.equal(receipt.proofVerifiedOnChain,true);
const browser=await chromium.launch({headless:true});
let monitor;
try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const response=await page.goto(`https://blind-signal.vercel.app/jobs/${jobId}`,{waitUntil:'networkidle',timeout:90000});
  assert.equal(response.status(),200);
  const providerStage=await page.locator('.timeline-item').nth(1).innerText();
  assert.match(providerStage,/Proof confirmed on-chain/);
  assert.equal(await page.getByText('Provider telemetry unavailable').count(),0);
  monitor={url:page.url(),providerStage};
}finally{await browser.close();}
const evidence={deploymentId:deployment.deploymentId,jobId:String(jobId),fundingHash,settlementHash:finalReport.txHash,source:'PROVIDER_REPORTED',reports,finalReport,proofVerifiedOnChain:true,monitor,passed:true};
if(existingEvidence?.passed)assert.equal(existingEvidence.jobId,String(jobId),'EVIDENCE_JOB_MISMATCH');
else json(path,evidence);
console.log(JSON.stringify({jobId:String(jobId),observedStages:reports.map(r=>r.stage),settlementHash:finalReport.txHash,proofVerifiedOnChain:true,monitorCorrect:true,passed:true}));
