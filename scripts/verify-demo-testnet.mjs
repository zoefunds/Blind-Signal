import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,statSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from '@playwright/test';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import manifest from '../deployments/testnet.json' with {type:'json'};

const runId=process.argv[2];
if(!runId||!/^[a-z0-9-]{1,48}$/.test(runId))throw new Error('RUN_ID_REQUIRED');
const statePath=`private/live-demo-${runId}.json`;
const videoPath=`docs/evidence/media/live-testnet-journey-${runId}.webm`;
const posterPath=`docs/evidence/media/live-testnet-journey-${runId}-poster.png`;
const evidencePath=`docs/evidence/live-testnet-demo-${runId}.json`;
const state=JSON.parse(readFileSync(statePath,'utf8'));
assert.equal(state.stage,'VIDEO_RECORDED_VERIFIED');
assert(/^[a-f0-9]{64}$/.test(state.fundingHash));
assert(/^[a-f0-9]{64}$/.test(state.settlementHash));
if(!existsSync(videoPath))throw new Error('PUBLIC_VIDEO_NOT_STAGED: review and copy the recorded video to docs/evidence/media before running demo:verify');
const sha256=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
const client=new BlindSignalClient(manifest);
await client.verifyDeployment();
const job=await client.getJob(BigInt(state.jobId));
assert.equal(job.status,2);
assert.equal(job.terms.buyer,state.buyer);
assert.equal(job.terms.service_id,1n);
assert.equal(job.terms.price,5_000_000n);
assert.equal(job.terms.payout,4_900_000n);
assert.equal(job.terms.fee,100_000n);
assert.equal(job.terms.asset,manifest.asset.sac);
async function transaction(hash,source){
 const response=await fetch(`${manifest.horizonUrl}/transactions/${hash}`,{signal:AbortSignal.timeout(30000)});
 assert.equal(response.status,200);
 const tx=await response.json();
 assert.equal(tx.successful,true);
 assert.equal(tx.source_account,source);
 return {hash,ledger:tx.ledger,closedAtUtc:tx.created_at};
}
const funding=await transaction(state.fundingHash,job.terms.buyer);
const settlement=await transaction(state.settlementHash,job.terms.provider);
assert(funding.ledger<settlement.ledger);
async function officialEffects(hash){
 const response=await fetch(`${manifest.horizonUrl}/transactions/${hash}/effects?limit=200`,{signal:AbortSignal.timeout(30000)});
 assert.equal(response.status,200);
 const body=await response.json();
 return body._embedded.records.filter(row=>row.asset_code===manifest.asset.code&&row.asset_issuer===manifest.asset.issuer);
}
const funded=await officialEffects(state.fundingHash),paid=await officialEffects(state.settlementHash);
function hasEffect(rows,type,amount,address,contract){return rows.some(row=>row.type===type&&row.amount===amount&&(!address||row.account===address)&&(!contract||row.contract===contract));}
assert(hasEffect(funded,'account_debited','0.5000000',job.terms.buyer));
assert(hasEffect(funded,'contract_credited','0.5000000',null,manifest.protocolId));
assert(hasEffect(paid,'contract_debited','0.4900000',null,manifest.protocolId));
assert(hasEffect(paid,'account_credited','0.4900000',job.terms.provider));
assert(hasEffect(paid,'contract_debited','0.0100000',null,manifest.protocolId));
assert(hasEffect(paid,'account_credited','0.0100000',manifest.treasury));
const proofResponse=await fetch(`https://blind-signal-api.vercel.app/v1/jobs/${state.jobId}/proof`,{signal:AbortSignal.timeout(30000)});
assert.equal(proofResponse.status,200);
const proof=(await proofResponse.json()).data;
assert.equal(proof.tx_hash,state.settlementHash);
const receipt=await client.verifyReceipt(BigInt(state.jobId),proof.bundle);
assert.equal(receipt.proofVerifiedOnChain,true);
assert.equal(receipt.publicBundleVerified,true);
const browser=await chromium.launch({headless:true});
let video;
try{
 const page=await browser.newPage();
 await page.goto(pathToFileURL(resolve(videoPath)).href);
 const element=page.locator('video');await element.waitFor();
 video=await element.evaluate(async node=>{if(node.readyState<1)await new Promise(resolve=>node.addEventListener('loadedmetadata',resolve,{once:true}));return {durationSeconds:node.duration,width:node.videoWidth,height:node.videoHeight};});
}finally{await browser.close();}
assert(video.durationSeconds>60&&video.durationSeconds<600);
assert.equal(video.width,1280);assert.equal(video.height,720);
const evidence={schemaVersion:1,observedAtUtc:new Date().toISOString(),network:'Stellar Testnet',deploymentId:manifest.deploymentId,runId,jobId:String(state.jobId),serviceId:'1',snapshotVersion:String(job.terms.snapshot.data.version),answer:job.answer,proofDigest:Buffer.from(job.proof_digest).toString('hex'),funding,settlement,asset:{code:manifest.asset.code,issuer:manifest.asset.issuer,sac:manifest.asset.sac},officialAssetEffects:{buyerDebit:'0.5000000',protocolEscrowCredit:'0.5000000',protocolProviderDebit:'0.4900000',providerCredit:'0.4900000',protocolTreasuryDebit:'0.0100000',treasuryCredit:'0.0100000'},proofVerifiedOnChain:true,publicBundleVerified:true,video:{path:`media/live-testnet-journey-${runId}.webm`,sha256:sha256(videoPath),bytes:statSync(videoPath).size,...video,...(existsSync(posterPath)?{posterPath:`media/live-testnet-journey-${runId}-poster.png`,posterSha256:sha256(posterPath)}:{})},scope:'New purchase signed by a dedicated local SDK Testnet identity; hosted provider generated the real proof and settled. Historical invalid-proof, refund and agent scenes are separately captioned. No installed wallet approval.',passed:true};
if(existsSync(evidencePath)){
 const prior=JSON.parse(readFileSync(evidencePath,'utf8'));
 assert.equal(prior.funding.hash,evidence.funding.hash);
 assert.equal(prior.settlement.hash,evidence.settlement.hash);
 assert.equal(prior.video.sha256,evidence.video.sha256);
 if(prior.video.posterSha256)assert.equal(prior.video.posterSha256,evidence.video.posterSha256);
}else writeFileSync(evidencePath,JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(evidence));
