import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readFileSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {Address} from '@stellar/stellar-sdk';
import {chromium} from '@playwright/test';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {identity,nativeToScVal,read,SAC} from './testnet-lib.mjs';
import {assertDemoPurchaseIntent} from './demo-signer-guard.mjs';
import manifest from '../deployments/testnet.json' with {type:'json'};

const runId=process.argv[2];
if(!runId||!/^[a-z0-9-]{1,48}$/.test(runId))throw new Error('RUN_ID_REQUIRED');
const activePath='private/active-demo-recording.json';
if(existsSync(activePath)){
 const active=JSON.parse(readFileSync(activePath,'utf8'));
 throw new Error(`DEMO_RECONCILIATION_REQUIRED:${active.runId}: inspect its saved funding hash, job and escrow before another recording`);
}
const statePath=`private/live-demo-${runId}.json`;
const output=resolve(`private/live-demo-${runId}.webm`);
if(existsSync(statePath)||existsSync(output))throw new Error('RUN_ALREADY_STARTED_RECONCILE_OR_USE_A_NEW_RUN_ID');
const origin='https://blind-signal.vercel.app';
const api='https://blind-signal-api.vercel.app';
const readyResponse=await fetch(`${api}/readyz`,{signal:AbortSignal.timeout(15_000)});
assert.equal(readyResponse.status,200);
const ready=await readyResponse.json();
assert.equal(ready.ready,true);assert.equal(ready.network,'testnet');
assert.equal(manifest.networkPassphrase,'Test SDF Network ; September 2015');
assert.equal(manifest.asset.issuer,'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5');
const buyer=identity('buyer');
let reviewedQuote;
const client=new BlindSignalClient(manifest,{publicKey:buyer.publicKey(),networkPassphrase:manifest.networkPassphrase,signTransaction:async xdr=>{
 assert(reviewedQuote,'DEMO_SIGNER_QUOTE_MISSING');
 const tx=assertDemoPurchaseIntent(xdr,{buyer:buyer.publicKey(),protocolId:manifest.protocolId,networkPassphrase:manifest.networkPassphrase,quote:reviewedQuote,abi:client.abi});
 tx.sign(buyer);return tx.toXDR();
}});
await client.verifyDeployment();
const service=await client.getService(1n);
const presenceResponse=await fetch(`${api}/v1/providers/${service.provider}/presence`,{signal:AbortSignal.timeout(15_000)});
assert.equal(presenceResponse.status,200);
const presence=await presenceResponse.json();
assert.equal(presence.online,true,'Provider self-reported heartbeat must be recent before recording');
const quoteResult=await client.quote(1n,500n);
assert.equal(quoteResult.price,5_000_000n);
const {expiresAt:_expiresAt,fee:_fee,payout:_payout,asOfLedger:_asOfLedger,...quote}=quoteResult;
reviewedQuote=quote;
async function balance(address){return await read(buyer,SAC,'balance',[nativeToScVal(Address.fromString(address))]);}
async function balances(){return {buyer:await balance(buyer.publicKey()),provider:await balance(service.provider),treasury:await balance(manifest.treasury),escrow:await balance(manifest.protocolId)};}
const before=await balances();
assert(before.buyer>=quote.price,'Insufficient official Testnet USDC for the actual purchase');
const state={stage:'PREFLIGHT_COMPLETE',buyer:buyer.publicKey(),serviceId:'1',threshold:'500'};
const save=()=>writeFileSync(statePath,JSON.stringify(state,null,2)+'\n',{mode:0o600});
save();

mkdirSync('private/live-demo-raw',{recursive:true});
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:1,recordVideo:{dir:'private/live-demo-raw',size:{width:1280,height:720}}});
const page=await context.newPage(),video=page.video();
const visited=[],errors=[];
page.on('pageerror',error=>errors.push(String(error)));
async function caption(value){await page.evaluate(text=>{
 let frame=document.getElementById('blindsignal-recording-caption');
 if(!frame){frame=document.createElement('aside');frame.id='blindsignal-recording-caption';frame.style.cssText='position:fixed;z-index:2147483647;left:3%;right:3%;bottom:2%;padding:15px 22px;background:rgba(8,23,20,.95);border:1px solid #91dc9e;border-radius:14px;color:#f4f9ee;font:600 22px/1.35 system-ui,sans-serif;box-shadow:0 12px 32px #0008;pointer-events:none;text-align:center';document.body.append(frame);}
 frame.textContent=text;
 },value);}
async function scene(path,label,durationMs,action){
 const response=await page.goto(`${origin}${path}`,{waitUntil:'domcontentloaded',timeout:60_000});
 assert.equal(response?.status(),200,`${path} HTTP 200`);
 await page.locator('h1').first().waitFor({state:'visible',timeout:20_000});
 await caption(label);await action?.();visited.push({path,status:response.status(),caption:label});
 await page.waitForTimeout(durationMs);
}
let id,settlementHash,proofVerified=false,after;
try{
 await scene('/','LIVE STELLAR TESTNET · Buy a bounded answer without receiving the provider’s private records.',10_000);
 await scene('/marketplace','LIVE MARKETPLACE · The service price, provider and committed snapshot are public.',10_000);
 await scene('/marketplace/1','INVENTORY THRESHOLD · Select 500 units. YES and NO are both billable only with a valid proof.',13_000,async()=>page.getByRole('button',{name:'500 units',exact:true}).click());
 await caption('NEW PURCHASE · A dedicated local Testnet SDK signer funds 0.50 official test USDC escrow. This is not an installed-wallet approval.');
 writeFileSync(activePath,JSON.stringify({runId,statePath,startedAtUtc:new Date().toISOString()},null,2)+'\n',{mode:0o600,flag:'wx'});
 const funded=await client.createDirectJob(quote,(hash)=>{state.fundingHash=hash;state.stage='SIGNED_HASH_SAVED_BEFORE_BROADCAST';save();});
 if(funded.status!=='SUCCESS')throw new Error(`FUNDING_UNRESOLVED_RECONCILE_ORIGINAL_HASH:${funded.hash}`);
 id=funded.result;state.jobId=String(id);state.stage='FUNDED';save();
 await caption(`CONFIRMED FUNDING · Job #${id}, transaction ${funded.hash.slice(0,12)}… on Stellar Testnet. The provider now owes a proof or the buyer can refund after expiry.`);
 await page.waitForTimeout(8_000);
 await scene(`/jobs/${id}`,'LIVE JOB MONITOR · Provider reports are informative; only the contract can confirm proof and payment.',14_000);
 const terminal=await client.waitForJob(id,{timeoutMs:240_000});
 assert.equal(terminal.status,2,'A real provider proof must settle the new job');
 let proofResponse;
 for(let attempt=0;attempt<45;attempt++){
  proofResponse=await fetch(`${api}/v1/jobs/${id}/proof`,{signal:AbortSignal.timeout(30_000)});
  if(proofResponse.status===200)break;
  assert.equal(proofResponse.status,404,'Unexpected public proof API response');
  await new Promise(resolve=>setTimeout(resolve,2000));
 }
 assert.equal(proofResponse?.status,200,'Settled public proof bundle did not index in time');
 const proof=(await proofResponse.json()).data;
 assert.equal(proof.job_id,String(id));
 settlementHash=proof.tx_hash;
 const receipt=await client.verifyReceipt(id,proof.bundle);
 assert.equal(receipt.proofVerifiedOnChain,true);assert.equal(receipt.publicBundleVerified,true);proofVerified=true;
 after=await balances();
 assert.equal(after.buyer-before.buyer,-5_000_000n);
 assert.equal(after.provider-before.provider,4_900_000n);
 assert.equal(after.treasury-before.treasury,100_000n);
 assert.equal(after.escrow,before.escrow);
 await scene(`/receipts/${id}`,'NEW CONFIRMED RECEIPT · The public proof matches job terms; provider +0.49, treasury +0.01 test USDC.',21_000,async()=>{
  await page.getByRole('button',{name:'Independently verify public proof'}).click();
  await page.getByText('Native BN254 verifier accepted the public proof (read-only RPC simulation)').waitFor({timeout:30_000});
  await page.getByText('Cryptographic binding').scrollIntoViewIfNeeded();
 });
 await scene('/docs/privacy','ADVERSARIAL CHECK · Historical altered-proof simulation was rejected; it was not a failed ledger transaction.',14_000);
 await scene('/jobs/45','HISTORICAL REFUND #45 · After provider proving failed, the original buyer recovered the full 0.50 test USDC escrow.',15_000);
 await scene('/receipts/10','HISTORICAL AGENT JOB #10 · A bounded vault funded this separate verified purchase.',16_000);
 await scene('/docs/agents','AGENT CONTROLS · On-chain service allowlist, per-job limit, gross cap, expiry and owner revocation.',14_000);
 await scene('/explorer','LIVE CHAIN INDEX · Inspect confirmed Testnet events; transaction hashes are in the public evidence file.',13_000);
 await scene(`/receipts/${id}`,'NO VALID PROOF, NO PAYMENT · New job confirmed on Stellar Testnet. Synthetic source records are self-attested.',11_000);
 assert.deepEqual(errors,[],'recorded browser page errors');
}finally{await context.close();await browser.close();}
const recorded=await video.path();
renameSync(recorded,output);
state.stage='VIDEO_RECORDED_VERIFIED';state.settlementHash=settlementHash;save();
unlinkSync(activePath);
console.log(JSON.stringify({runId,output,jobId:String(id),fundingHash:state.fundingHash,settlementHash,proofVerified,buyerDeltaAtomic:String(after.buyer-before.buyer),providerDeltaAtomic:String(after.provider-before.provider),treasuryDeltaAtomic:String(after.treasury-before.treasury),visited,errors,scope:'actual locally SDK-signed new Testnet purchase and hosted settlement; historical invalid-proof simulation, refund and agent job labeled separately; no installed wallet approval',passed:true}));
