import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {chromium,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
const page=await context.newPage();
const errors=[];page.on('pageerror',error=>errors.push(error.message));
const checks=[];
try {
  await page.goto(`${origin}/docs/api`,{waitUntil:'networkidle'});
  const source=JSON.parse(await readFile('docs/openapi.json','utf8'));
  const expected=await page.request.get(`${origin}/api/openapi.json`);
  assert.equal(expected.status(),200);
  assert.deepEqual(await expected.json(),source);
  const section=page.getByRole('region',{name:'OpenAPI specification'});
  await expect(section).toBeVisible();
  const link=section.getByRole('link',{name:'Open API specification'});
  await expect(link).toHaveAttribute('href','/api/openapi.json');
  const popupPromise=page.waitForEvent('popup');
  await link.click();
  const popup=await popupPromise;await popup.waitForLoadState();
  assert.equal(new URL(popup.url()).pathname,'/api/openapi.json');
  await popup.close();
  checks.push('Raw specification link opens the actual same-origin endpoint');

  let release;
  const released=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/openapi.json',async route=>{await released;await route.continue();},{times:1});
  const downloading=page.waitForEvent('download');
  await section.getByRole('button',{name:'Download OpenAPI JSON'}).click();
  await expect(section.getByRole('button',{name:'Downloading specification…'})).toBeDisabled();
  release();
  const download=await downloading;
  assert.equal(download.suggestedFilename(),'blindsignal-openapi.json');
  const downloaded=JSON.parse(await readFile(await download.path(),'utf8'));
  assert.deepEqual(downloaded,source);
  await expect(section.getByRole('status')).toContainText('Specification downloaded');
  checks.push('Download matches committed specification; pending state disables duplicate requests');

  await page.route('**/api/openapi.json',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'ISOLATED_TEST_OUTAGE',message:'Isolated test: API unavailable'}})}),{times:1});
  await section.getByRole('button',{name:'Download OpenAPI JSON'}).click();
  await expect(section.getByRole('alert')).toContainText('Isolated test: API unavailable');
  await expect(section.getByRole('status')).toBeEmpty();
  const retried=page.waitForEvent('download');
  await section.getByRole('button',{name:'Try again'}).click();
  assert.deepEqual(JSON.parse(await readFile(await (await retried).path(),'utf8')),source);
  await expect(section.getByRole('alert')).toHaveCount(0);
  checks.push('Isolated 503 clears prior success and Retry downloads real API response');

  for(const invalid of [{},{openapi:'3.1.1',info:{title:'BlindSignal Testnet API'},paths:{}}]) {
    await page.route('**/api/openapi.json',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(invalid)}),{times:1});
    await section.getByRole('button',{name:'Download OpenAPI JSON'}).click();
    await expect(section.getByRole('alert')).toContainText('invalid specification');
  }
  const finalDownload=page.waitForEvent('download');
  await section.getByRole('button',{name:'Try again'}).click();
  await finalDownload;
  checks.push('Malformed and empty isolated responses are rejected; real retry succeeds');
  const viewports=[];
  for(const width of [320,390,768,1440,3440]) {
    await page.setViewportSize({width,height:900});
    if(width<=900)await expect(page.locator('#workspace-navigation')).toBeHidden();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`overflow at ${width}`);
    const accessibility=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
    assert.deepEqual(accessibility.violations.map(item=>item.id),[],`a11y at ${width}`);
    viewports.push({width,overflow:false,automatedA11yViolations:0});
  }
  await page.setViewportSize({width:390,height:844});
  await expect(page.locator('#workspace-navigation')).toBeHidden();
  await section.scrollIntoViewIfNeeded();
  await page.screenshot({path:'docs/evidence/ui/api-documentation-390-2026-12-23.png'});
  await page.goto(`${origin}/docs/getting-started`,{waitUntil:'networkidle'});
  await expect(page.getByText(/separate Submit action/)).toBeVisible();
  assert.deepEqual(errors,[]);
  const evidence={observedAtUtc:new Date().toISOString(),origin,checks,viewports,specificationSha256:createHash('sha256').update(JSON.stringify(source,null,2)+'\n').digest('hex'),separateSignSubmitGuidance:true,pageErrors:errors,signatures:0,broadcasts:0,scope:'Real hosted documentation and downloads. Outage/malformed/empty responses and delayed response are isolated Playwright interceptions only. No installed wallet interaction; automated accessibility is not manual screen-reader acceptance.'};
  await writeFile('docs/evidence/ui/api-documentation-2026-12-23.json',JSON.stringify(evidence,null,2)+'\n');
  console.log(JSON.stringify(evidence));
} finally {await browser.close();}
