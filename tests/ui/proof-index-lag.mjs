import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';

const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const browser=await chromium.launch({headless:true});
const pageErrors=[];
const checks=[];
try {
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const page=await context.newPage();
  page.on('pageerror',error=>pageErrors.push(error.message));
  let proofRequests=0;
  await page.route('**/api/v1/jobs/50/proof',async route=>{
    proofRequests++;
    if(proofRequests<=2){
      await route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({error:{code:'PROOF_BUNDLE_UNAVAILABLE',message:'Proof bundle unavailable'}})});
      return;
    }
    await route.continue();
  });
  await page.goto(`${origin}/receipts/50`,{waitUntil:'networkidle'});
  await page.getByRole('button',{name:'Independently verify public proof'}).click();
  await expect(page.getByRole('status').filter({hasText:'Waiting for the public proof to be indexed'})).toBeVisible({timeout:30000});
  await expect(page.getByText('Native BN254 verifier accepted the public proof (read-only RPC simulation)')).toBeVisible({timeout:60000});
  assert.equal(proofRequests,3);
  assert.deepEqual(pageErrors,[]);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  checks.push({case:'Transient 404 then real indexed Testnet bundle',proofRequests,publicVerifierAccepted:true,pageErrors:0,overflow:false});
  await context.close();

  const missingContext=await browser.newContext({viewport:{width:1440,height:900}});
  const missingPage=await missingContext.newPage();
  missingPage.on('pageerror',error=>pageErrors.push(error.message));
  let missingRequests=0;
  await missingPage.route('**/api/v1/jobs/50/proof',async route=>{
    missingRequests++;
    await route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({error:{code:'PROOF_BUNDLE_UNAVAILABLE',message:'Proof bundle unavailable'}})});
  });
  await missingPage.goto(`${origin}/receipts/50`,{waitUntil:'networkidle'});
  await missingPage.getByRole('button',{name:'Independently verify public proof'}).click();
  await expect(missingPage.getByText('The settlement is confirmed, but its public proof has not been indexed yet. Try verification again shortly.')).toBeVisible({timeout:60000});
  assert.equal(missingRequests,6);
  assert.equal(await missingPage.getByText('Native BN254 verifier accepted the public proof (read-only RPC simulation)').count(),0);
  assert.deepEqual(pageErrors,[]);
  checks.push({case:'Persistent isolated 404 remains an actionable pending state',proofRequests:missingRequests,falseVerificationClaims:0,pageErrors:0});
  await missingContext.close();
  console.log(JSON.stringify({origin,network:'Stellar Testnet',jobId:'50',testMode:'two isolated API 404 fixtures followed by real public proof; separate persistent 404 fixture',checks,passed:true}));
} finally {await browser.close();}
