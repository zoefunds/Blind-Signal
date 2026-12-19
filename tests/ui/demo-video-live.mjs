import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const origin='https://blind-signal.vercel.app';
const browser=await chromium.launch({headless:true});
const pageErrors=[],viewports=[];
try{
 const context=await browser.newContext({viewport:{width:390,height:844}});
 const page=await context.newPage();
 page.on('pageerror',error=>pageErrors.push(error.message));
 for(const width of [390,1440]){
  await page.setViewportSize({width,height:844});
  const response=await page.goto(`${origin}/demo`,{waitUntil:'networkidle',timeout:90000});
  assert.equal(response?.status(),200);
  await expect(page.getByRole('heading',{name:'Watch a verified Testnet journey'})).toBeVisible();
  const video=page.locator('video[aria-label="BlindSignal job 57 Testnet purchase, proof, settlement, and receipt walkthrough"]');
  await expect(video).toBeVisible();
  assert.equal(await video.getAttribute('controls'),'');
  assert.equal(await video.getAttribute('poster'),'/media/live-testnet-journey-2026-12-18-c-poster.png');
  assert.equal(await video.locator('source').getAttribute('src'),'/media/live-testnet-journey-2026-12-18-c.webm');
  const metadata=await video.evaluate(async element=>{
   if(element.readyState<1)await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(new Error('VIDEO_METADATA_TIMEOUT')),30000);
    element.addEventListener('loadedmetadata',()=>{clearTimeout(timeout);resolve();},{once:true});
    element.addEventListener('error',()=>{clearTimeout(timeout);reject(new Error('VIDEO_LOAD_FAILED'));},{once:true});
   });
   return {durationSeconds:element.duration,width:element.videoWidth,height:element.videoHeight};
  });
  assert(metadata.durationSeconds>175&&metadata.durationSeconds<180);
  assert.equal(metadata.width,1280);assert.equal(metadata.height,720);
  if(width===390)await page.screenshot({path:'docs/evidence/ui/demo-video-390-2026-12-18.png',fullPage:true});
  const playedSeconds=await video.evaluate(async element=>{
   element.muted=true;
   await element.play();
   await new Promise(resolve=>setTimeout(resolve,1100));
   element.pause();
   return element.currentTime;
  });
  assert(playedSeconds>0.5,`VIDEO_DID_NOT_ADVANCE:${playedSeconds}`);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await expect(page.getByText('uniformly sped up by 1.16×',{exact:false})).toBeVisible();
  await expect(page.getByText('does not show an installed wallet approval',{exact:false})).toBeVisible();
  const receipt=page.getByRole('link',{name:'Verify job #57 receipt'});
  assert.equal(await receipt.getAttribute('href'),'/receipts/57');
  const evidence=page.getByRole('link',{name:'Inspect transaction evidence'});
  const evidenceUrl=await evidence.getAttribute('href');
  assert.equal(evidenceUrl,'/media/live-testnet-demo-2026-12-18-c.json');
  const accessibility=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  assert.deepEqual(accessibility.violations.map(violation=>({id:violation.id,nodes:violation.nodes.map(node=>node.target)})),[]);
  viewports.push({width,httpStatus:response.status(),metadata,playedSeconds,noOverflow:true,automatedA11yViolations:0});
 }
 const receiptResponse=await page.request.get(`${origin}/receipts/57`);
 assert.equal(receiptResponse.status(),200);
 const evidenceResponse=await page.request.get(`${origin}/media/live-testnet-demo-2026-12-18-c.json`);
 assert.equal(evidenceResponse.status(),200);
 await context.close();
 const outageContext=await browser.newContext({viewport:{width:390,height:844}});
 const mediaPattern='**/media/live-testnet-journey-2026-12-18-c.webm';
 let interceptedMedia=0;
 await outageContext.route(mediaPattern,route=>{interceptedMedia++;return route.fulfill({status:503,body:'ISOLATED_VIDEO_OUTAGE'});});
 const outagePage=await outageContext.newPage();
 outagePage.on('pageerror',error=>pageErrors.push(error.message));
 await outagePage.goto(`${origin}/demo`,{waitUntil:'networkidle',timeout:90000});
 const videoError=outagePage.getByRole('alert').filter({hasText:'The recording could not load'});
 await expect(videoError).toBeVisible({timeout:30000});
 assert(interceptedMedia>0,'VIDEO_REQUEST_NOT_INTERCEPTED');
 await expect(outagePage.getByRole('link',{name:'Verify job #57 receipt'})).toBeVisible();
 await expect(outagePage.getByRole('link',{name:'Inspect transaction evidence'})).toBeVisible();
 await outageContext.unroute(mediaPattern);
 await videoError.getByRole('button',{name:'Retry recording'}).click();
 await expect(videoError).toHaveCount(0,{timeout:30000});
 await expect.poll(()=>outagePage.locator('video').evaluate(element=>element.readyState)).toBeGreaterThanOrEqual(1);
 assert.deepEqual(pageErrors,[]);
 const result={observedAtUtc:new Date().toISOString(),origin,jobId:'57',viewports,receiptHttpStatus:receiptResponse.status(),evidenceHttpStatus:evidenceResponse.status(),mediaFailureRecovery:'ISOLATED_503_THEN_RETRY_LOADED',pageErrors,screenshot:'docs/evidence/ui/demo-video-390-2026-12-18.png',scope:'Hosted Vercel media playback and links; one isolated 503 video response and retry. No wallet signing or transaction sent.',passed:true};
 writeFileSync('docs/evidence/ui/demo-video-live-2026-12-18.json',JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result));
 await outageContext.close();
}finally{await browser.close();}
