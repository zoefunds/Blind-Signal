import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';

const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const jobId='42';
const response=await fetch(`https://blind-signal-api.vercel.app/v1/jobs/${jobId}`);
assert.equal(response.status,200);
const job=await response.json();
assert.equal(job.data.status,2);assert.equal(job.data.terms.service_id,'1');
const pending={...job,data:{...job.data,status:1,answer:null,proof_digest:null,terminal_at:null,terms:{...job.data.terms,expires_at:String(Math.floor(Date.now()/1000)+3600)}}};
const browser=await chromium.launch({headless:true});
const errors=[];
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route(`**/api/v1/jobs/${jobId}`,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(pending)}));
 await page.route(`**/api/v1/jobs/${jobId}/telemetry`,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({source:'PROVIDER_REPORTED',stage:null,txHash:null,updatedAt:null,fresh:false})}));
 await page.route('**/api/v1/providers/**/presence',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({source:'PROVIDER_REPORTED',online:false,lastSeen:null})}));
 await page.goto(`${origin}/jobs/${jobId}`,{waitUntil:'networkidle',timeout:90000});
 await expect(page.getByText('Waiting for a provider progress report')).toBeVisible();
 await expect(page.getByText('No recent provider heartbeat · settlement unconfirmed')).toBeVisible();
 await expect(page.getByText('The provider may be offline. The full escrow remains refundable after the on-chain deadline.')).toBeVisible();
 await expect(page.getByText(/Refund eligibility in \d+ seconds, based on the last confirmed ledger/)).toBeVisible();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.equal(await page.evaluate(()=>{const badge=[...document.querySelectorAll('.job-provider-status .pill')].find(node=>node.textContent?.includes('No recent provider heartbeat'));const panel=badge?.closest('.panel');return !!badge&&!!panel&&badge.getBoundingClientRect().right<=panel.getBoundingClientRect().right-8;}),true,'provider heartbeat badge stays inside its panel');
 await page.screenshot({path:'docs/evidence/ui/provider-heartbeat-390.png',fullPage:true});
 await page.unroute('**/api/v1/providers/**/presence');
 await page.route('**/api/v1/providers/**/presence',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({source:'PROVIDER_REPORTED',online:true,lastSeen:new Date().toISOString()})}));
 await page.reload({waitUntil:'networkidle'});
 await expect(page.getByText('Provider-reported heartbeat recent · proof still required')).toBeVisible();
 await expect(page.getByText('Waiting for a provider progress report')).toBeVisible();
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
const evidence={origin,jobId,mode:'ISOLATED_PENDING_AND_HEARTBEAT_RESPONSES_FROM_REAL_SETTLED_TESTNET_JOB',offlineRecoveryVisible:true,onlineHeartbeatExplicitlyNotSettlement:true,ledgerBasedRefundHintVisible:true,mobileOverflow:false,pageErrors:errors,screenshot:'docs/evidence/ui/provider-heartbeat-390.png',passed:true};
writeFileSync('docs/evidence/ui/provider-heartbeat-monitor.json',JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify(evidence));
