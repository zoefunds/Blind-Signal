import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const api=process.env.API_ORIGIN??'https://blind-signal-api.vercel.app';
async function read(url){
 let last;
 for(let attempt=0;attempt<3;attempt++){
  try{return await fetch(url,{signal:AbortSignal.timeout(20000)});}catch(error){last=error;}
 }
 throw last;
}
const events={};
for(const kind of ['settled','refunded']){
 const response=await read(`${api}/v1/explorer/events?kind=${kind}&limit=1`);
 assert.equal(response.status,200);
 const body=await response.json();
 assert.equal(body.coverageGap,false);
 assert.equal(body.stale,false);
 const event=body.data?.[0];
 assert.equal(event?.data?.data?.kind,kind);
 assert.match(event.data.data.id,/^[1-9][0-9]*$/);
 assert.match(event.tx_hash,/^[a-f0-9]{64}$/);
 events[kind]={jobId:event.data.data.id,ledger:event.ledger,txHash:event.tx_hash};
}
const receiptResponse=await read(`${api}/v1/jobs/${events.settled.jobId}/receipt`);
assert.equal(receiptResponse.status,200);
const receipt=await receiptResponse.json();
assert.equal(receipt.data.proofVerifiedOnChain,true);
const refundResponse=await read(`${api}/v1/jobs/${events.refunded.jobId}`);
assert.equal(refundResponse.status,200);
const refund=await refundResponse.json();
assert.equal(refund.data.status,3);
const browser=await chromium.launch({headless:true});
const widths=[],pageErrors=[];
let mobileAccessibilityViolations=null;
try{
 for(const width of [390,1440]){
  const context=await browser.newContext({viewport:{width,height:900}});
  const page=await context.newPage();
  page.on('pageerror',error=>pageErrors.push(error.message));
  const response=await page.goto(origin,{waitUntil:'networkidle',timeout:60000});
  assert.equal(response.status(),200);
  await expect(page.getByRole('heading',{level:1,name:'Buy answers. Not data.'})).toBeVisible();
  await expect(page.getByText('Purchase cryptographically verified intelligence from private datasets. Stellar Testnet settles only when a valid proof satisfies the job.')).toBeVisible();
  await expect(page.getByRole('heading',{name:'No valid proof. No payment.'})).toBeVisible();
  await expect(page.getByRole('link',{name:/Inspect confirmed receipt/})).toHaveAttribute('href',`/receipts/${events.settled.jobId}`);
  await expect(page.getByRole('link',{name:/Inspect confirmed refund/})).toHaveAttribute('href',`/jobs/${events.refunded.jobId}`);
  await expect(page.getByText(`Job #${events.settled.jobId} · ledger ${events.settled.ledger}`)).toBeVisible();
  await expect(page.getByText(`Job #${events.refunded.jobId} · ledger ${events.refunded.ledger}`)).toBeVisible();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  if(width===390){
   const audit=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
   mobileAccessibilityViolations=audit.violations.map(violation=>violation.id);
   assert.deepEqual(mobileAccessibilityViolations,[]);
  }
  widths.push({width,status:200,settledJob:events.settled.jobId,refundedJob:events.refunded.jobId,noOverflow:true});
  await context.close();
 }
 const page=await browser.newPage({viewport:{width:390,height:844}});
 await page.route('**/api/v1/explorer/events?kind=settled&limit=1',route=>route.fulfill({status:503,contentType:'application/json',body:'{"error":"isolated outage"}'}));
 await page.goto(origin,{waitUntil:'networkidle',timeout:60000});
 await expect(page.getByText('Events unavailable.')).toBeVisible();
 await expect(page.getByRole('button',{name:'Try again'})).toBeVisible();
 await page.close();
 assert.deepEqual(pageErrors,[]);
 const evidence={observedAtUtc:new Date().toISOString(),origin,api,source:'Actual indexed Testnet events and authoritative job/receipt; outage state tested with an explicitly isolated HTTP 503',events,settledProofVerifiedOnChain:true,refundStatus:refund.data.status,widths,mobileAccessibilityViolations,isolatedErrorState:true,pageErrors,passed:true};
 writeFileSync('docs/evidence/ui/landing-outcomes-2026-12-17.json',JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
}finally{await browser.close();}
