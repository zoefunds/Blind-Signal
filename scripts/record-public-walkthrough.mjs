import assert from 'node:assert/strict';
import {mkdirSync,renameSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {chromium} from '@playwright/test';

const origin='https://blind-signal.vercel.app';
const output=resolve(process.env.WALKTHROUGH_OUTPUT??'private/public-verification-walkthrough.webm');
const ready=await fetch(`${origin}/api/readyz`).then(r=>r.json());
assert.equal(ready.ready,true,'live Testnet API must be ready');
assert.equal(ready.network,'testnet');
for(const [id,status] of [['39',2],['36',3]]){
  const response=await fetch(`${origin}/api/v1/jobs/${id}`);
  assert.equal(response.status,200);
  const body=await response.json();
  assert.equal(body.data.status,status,`job #${id} historical terminal state`);
}

mkdirSync(dirname(output),{recursive:true});
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:1,recordVideo:{dir:'private/walkthrough-raw',size:{width:1280,height:720}}});
const page=await context.newPage();
const video=page.video();
const visited=[];const errors=[];
page.on('pageerror',error=>errors.push(String(error)));
async function caption(text){
  await page.evaluate(value=>{
    let frame=document.getElementById('blindsignal-recording-caption');
    if(!frame){
      frame=document.createElement('aside');frame.id='blindsignal-recording-caption';
      frame.style.cssText='position:fixed;z-index:2147483647;left:4%;right:4%;bottom:3%;padding:16px 22px;background:rgba(8,23,20,.94);border:1px solid #91dc9e;border-radius:15px;color:#f4f9ee;font:600 23px/1.35 system-ui,sans-serif;box-shadow:0 12px 32px #0007;pointer-events:none;text-align:center';
      document.body.append(frame);
    }
    frame.textContent=value;
  },text);
}
async function scene(path,text,durationMs,action){
  const response=await page.goto(origin+path,{waitUntil:'domcontentloaded'});
  assert.equal(response?.status(),200,`${path} HTTP 200`);
  await page.locator('h1').first().waitFor({state:'visible',timeout:20000});
  assert.equal(await page.getByText('This signal isn’t here').count(),0,`${path} is a real route`);
  await caption(text);
  await action?.();
  visited.push({path,status:response.status(),caption:text});
  await page.waitForTimeout(durationMs);
}
try{
  await scene('/','LIVE STELLAR TESTNET · Buy bounded answers while source records stay with the provider.',9000);
  await scene('/marketplace','LIVE MARKETPLACE · Services show their price, commitment version and snapshot age.',9000);
  await scene('/marketplace/1','LIVE INVENTORY SERVICE · Choose a 500-unit threshold; the contract fixes the eventual job terms.',10000,async()=>{
    await page.getByRole('button',{name:'500 units',exact:true}).click();
  });
  await scene('/jobs/39','HISTORICAL CONFIRMED JOB #39 · Real Testnet escrow funded, proof verified and USDC settled.',11000);
  await scene('/receipts/39','PUBLIC RECEIPT #39 · Verify the proof against the deployed contract and inspect both transaction hashes.',17000,async()=>{
    await page.getByRole('button',{name:'Independently verify public proof'}).click();
    await page.getByText('Native BN254 verifier accepted the public proof (read-only RPC simulation)').waitFor({timeout:20000});
    await page.getByText('Cryptographic binding').scrollIntoViewIfNeeded();
  });
  await scene('/jobs/36','HISTORICAL REFUND #36 · The expired unanswered job returned its full test USDC escrow.',10000);
  await scene('/docs/agents','ON-CHAIN AGENT POLICY · Allowlist, per-job limit, gross cap and revocation constrain delegation.',9000);
  await scene('/explorer','LIVE CHAIN INDEX · Inspect confirmed events and follow the public transaction evidence.',9000);
  await scene('/receipts/39','NO VALID PROOF. NO PAYMENT. · Valid YES and NO answers both settle; source data remains private.',9000);
  assert.deepEqual(errors,[],'browser page errors');
}finally{
  await context.close();
  await browser.close();
}
const recorded=await video.path();
renameSync(recorded,output);
console.log(JSON.stringify({output,origin,network:'Stellar Testnet',visited,errors,scope:'public unauthenticated walkthrough with historical confirmed jobs; no wallet signing or new transaction',passed:true},null,2));
