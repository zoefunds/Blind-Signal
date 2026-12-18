import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';

const origin='https://blind-signal.vercel.app';
const browser=await chromium.launch({headless:true});
const captures=[];
try{
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:width===1440?900:844},deviceScaleFactor:1});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const response=await page.goto(origin,{waitUntil:'networkidle',timeout:90000});
  assert.equal(response.status(),200);
  await expect(page.getByRole('heading',{level:1,name:/Buy answers/})).toBeVisible();
  assert.equal(await page.locator('nextjs-portal').count(),0,'production capture cannot include a development badge');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);
  const path=`docs/evidence/ui/judge-home-${width}.png`;
  await page.screenshot({path,fullPage:false,animations:'disabled'});
  captures.push({width,status:response.status(),overflow:false,pageErrors:errors,path});
  await page.close();
 }
}finally{await browser.close();}
const evidence={observedAtUtc:new Date().toISOString(),origin,method:'headless Chromium screenshots of the actual Vercel production alias; no response interception',captures,passed:true};
writeFileSync(`docs/evidence/ui/judge-screenshots-${new Date().toISOString().slice(0,10)}.json`,JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify(evidence));
