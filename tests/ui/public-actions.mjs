import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';

const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:390,height:844},acceptDownloads:true});
const checks=[];const errors=[];
page.on('pageerror',error=>errors.push(error.message));
try{
  await page.goto(origin+'/support',{waitUntil:'networkidle'});
  await page.getByLabel('What do you need help with?').selectOption('wallet');
  await expect(page.getByRole('heading',{name:'Check the selected network'})).toBeVisible();
  checks.push('Support topic changes recovery guidance');
  await page.getByLabel('What do you need help with?').selectOption('pending');
  const hash=page.getByLabel('Transaction hash');
  await hash.fill('abcd');
  await page.getByRole('button',{name:'Check actual transaction status'}).click();
  assert.equal(await hash.evaluate(element=>element.validity.patternMismatch),true);
  checks.push('Support rejects malformed transaction hash');
  await hash.fill('edea44754051be3702e0ba0ec7b492908ea177dcb114ec83a66ec0d97fc354b0');
  await page.getByRole('button',{name:'Check actual transaction status'}).click();
  await expect(page.getByText(/RPC status: SUCCESS/)).toBeVisible({timeout:30000});
  checks.push('Support checks confirmed Testnet transaction through API');
  const diagnosticsPromise=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download public diagnostics'}).click();
  const diagnostics=await diagnosticsPromise;
  assert.equal(diagnostics.suggestedFilename(),'blindsignal-diagnostics.json');
  checks.push('Support downloads public diagnostics');

  await page.goto(origin+'/docs',{waitUntil:'networkidle'});
  const manifestPromise=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download manifest'}).click();
  const manifest=await manifestPromise;
  assert.equal(manifest.suggestedFilename(),'blindsignal-testnet.json');
  checks.push('Docs download deployment manifest');

  await page.goto(origin+'/jobs',{waitUntil:'networkidle'});
  await page.getByLabel('Query status').selectOption('3');
  await expect(page.getByLabel('Query status')).toHaveValue('3');
  await expect(page.getByRole('cell',{name:'Refunded'}).first()).toBeVisible({timeout:30000});
  await page.getByLabel('Query status').selectOption('2');
  await expect(page.getByRole('cell',{name:'Settled'}).first()).toBeVisible({timeout:30000});
  checks.push('Queries filter real refunded and settled jobs');

  await page.goto(origin+'/explorer',{waitUntil:'networkidle'});
  await page.getByLabel('Filter events').fill('nonexistent-blindsignal-event');
  await expect(page.getByRole('heading',{name:'No events match this view'})).toBeVisible();
  await page.getByLabel('Filter events').fill('');
  await page.getByLabel('Event type').selectOption('refunded');
  await expect(page.getByLabel('Event type')).toHaveValue('refunded');
  checks.push('Explorer search and event type filter respond');

  await page.getByRole('button',{name:'Open navigation'}).click();
  await expect(page.getByRole('button',{name:'Open navigation'})).toHaveAttribute('aria-expanded','true');
  await page.getByRole('navigation',{name:'Resources'}).getByRole('link',{name:'Documentation'}).click();
  await expect(page).toHaveURL(origin+'/docs');
  checks.push('Mobile navigation opens and follows route');

  await page.goto(origin+'/settings',{waitUntil:'networkidle'});
  await expect(page.getByRole('button',{name:/Connect wallet/i}).first()).toBeVisible();
  checks.push('Settings enforces wallet gate');
  assert.deepEqual(errors,[],'no browser page errors');
  const evidence={origin,checks,errors,passed:true};
  await writeFile('docs/evidence/ui/public-actions.json',JSON.stringify(evidence,null,2)+'\n');
  console.log(JSON.stringify(evidence));
}finally{await browser.close();}
