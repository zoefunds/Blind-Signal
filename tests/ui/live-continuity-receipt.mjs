import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';

const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const jobId=process.argv[2]??'46';
assert.match(jobId,/^[1-9][0-9]{0,18}$/);
const browser=await chromium.launch({headless:true});
const checks=[];const errors=[];
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 page.on('pageerror',error=>errors.push(error.message));
 const jobResponse=await page.goto(`${origin}/jobs/${jobId}`,{waitUntil:'networkidle',timeout:60_000});
 assert.equal(jobResponse.status(),200);
 await expect(page.getByRole('heading',{name:`Query #${jobId}`})).toBeVisible();
 await expect(page.getByText('PROOF VERIFIED · SETTLEMENT CONFIRMED')).toBeVisible();
 await expect(page.getByText('Proof confirmed on-chain')).toBeVisible();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.getByRole('link',{name:/Open public receipt/}).click();
 await expect(page).toHaveURL(`${origin}/receipts/${jobId}`);
 checks.push(`Settled job #${jobId} shows confirmed proof and links to its public receipt at 390px`);
 await page.waitForLoadState('networkidle');
 await expect(page.getByText('PROOF VERIFIED · SETTLEMENT CONFIRMED')).toBeVisible();
 await page.getByRole('button',{name:'Independently verify public proof'}).click();
 await expect(page.getByText('Confirmed job state records atomic settlement')).toBeVisible({timeout:60_000});
 checks.push(`Fresh job #${jobId} receipt independently verifies its public proof and confirmed on-chain settlement`);
 for(const width of [390,1440]){
  await page.setViewportSize({width,height:900});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  checks.push(`${width}px receipt has no document overflow`);
 }
 assert.deepEqual(errors,[]);
 const evidence={observedAtUtc:new Date().toISOString(),origin,jobId,network:'Stellar Testnet',checks,pageErrors:errors,passed:true};
 writeFileSync(`docs/evidence/ui/continuity-job-${jobId}-receipt.json`,JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
}finally{await browser.close();}
