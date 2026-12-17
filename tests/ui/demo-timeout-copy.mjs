import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';

const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const jobId='44';
const live=await fetch(`https://blind-signal-api.vercel.app/v1/jobs/${jobId}`);
assert.equal(live.status,200);
const job=await live.json();assert.equal(job.data.status,3);assert.equal(job.data.terms.service_id,'3');assert.equal(job.data.terms.snapshot.data.version,'5');
const browser=await chromium.launch({headless:true});let telemetryRequests=0;const pageErrors=[];
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 page.on('pageerror',error=>pageErrors.push(error.message));
 page.on('request',request=>{if(request.url().includes(`/v1/jobs/${jobId}/telemetry`))telemetryRequests++;});
 await page.goto(`${origin}/marketplace`,{waitUntil:'networkidle',timeout:90000});
 const demoCard=page.locator('a[href="/marketplace/3"]');
 await expect(demoCard.getByText('Refund walkthrough')).toBeVisible();
 await expect(demoCard.getByText('No provider proof is scheduled for this synthetic demo.')).toBeVisible();
 await page.goto(`${origin}/marketplace/3`,{waitUntil:'networkidle'});
 await expect(page.getByText('Explicit refund walkthrough.')).toBeVisible();
 await expect(page.getByText('The hosted worker is configured to leave this demo service unsettled')).toBeVisible();
 await page.route(`**/api/v1/jobs/${jobId}`,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({...job,data:{...job.data,status:1,answer:null,proof_digest:null,terminal_at:null}})}));
 await page.goto(`${origin}/jobs/${jobId}`,{waitUntil:'networkidle',timeout:90000});
 await expect(page.getByRole('heading',{name:'Demo timeout'})).toBeVisible();
 await expect(page.getByText('No provider proof is scheduled · refund after expiry')).toBeVisible();
 await expect(page.getByText('This explicit demo service does not run a provider proof. Its funded escrow remains recoverable after the deadline.')).toBeVisible();
 await expect(page.getByText('Provider payout if settled')).toBeVisible();
 await page.unroute(`**/api/v1/jobs/${jobId}`);
 await page.reload({waitUntil:'networkidle'});
 await expect(page.getByText('Demo timeout completed · full refund')).toBeVisible();
 await expect(page.getByRole('heading',{name:'Refund confirmed'})).toBeVisible();
 await expect(page.getByText('Full escrow refunded to the original buyer wallet.')).toBeVisible();
 await expect(page.getByText('0.00 USDC',{exact:true})).toHaveCount(2);
 await page.screenshot({path:'docs/evidence/ui/timeout-refund-390.png',fullPage:true});
 assert.equal(telemetryRequests,0);assert.deepEqual(pageErrors,[]);
}finally{await browser.close();}
const evidence={origin,jobId,snapshotVersion:'5',marketplaceRefundDisclosure:true,serviceDetailRefundDisclosure:true,pendingView:'ISOLATED_STATUS_FIXTURE_FROM_REAL_JOB',terminalView:'LIVE_TESTNET_JOB',telemetryRequests,pageErrors,screenshot:'docs/evidence/ui/timeout-refund-390.png',passed:true};
writeFileSync('docs/evidence/ui/demo-timeout-copy.json',JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify(evidence));
