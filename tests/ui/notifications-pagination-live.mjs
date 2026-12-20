import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {identity} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const provider=identity('provider');
const browser=await chromium.launch({headless:true});
const errors=[];
try {
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await page.exposeBinding('__notificationBridge',async(_source,request)=>{
    if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:provider.publicKey()};
    if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
    if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
    if(request.type==='SUBMIT_BLOB'){
      assert.equal(request.accountToSign,provider.publicKey());
      assert.equal(request.networkPassphrase,manifest.networkPassphrase);
      const digest=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(request.blob)])).digest();
      return {signedBlob:Buffer.from(provider.sign(digest)).toString('base64'),signerAddress:provider.publicKey()};
    }
    throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
  });
  await context.addInitScript(()=>{window.freighter=true;window.addEventListener('message',event=>{const request=event.data;if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;Promise.resolve(window.__notificationBridge(request)).then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin)).catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));});});
  await page.goto(`${origin}/notifications`,{waitUntil:'networkidle',timeout:90_000});
  await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
  await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).click();
  await expect(page.getByRole('button',{name:'Mark all as read'})).toBeVisible();

  const get=async path=>{const response=await page.request.get(`${origin}/api${path}`);return {status:response.status(),body:await response.json()};};
  const first=await get('/v1/me/notifications?limit=1');
  assert.equal(first.status,200);
  assert.equal(first.body.data.length,1);
  assert.equal(first.body.hasMore,true,'provider needs at least two real events');
  assert('readThroughEventId' in first.body);
  assert.equal(typeof first.body.data[0].unread,'boolean');
  assert.equal(typeof first.body.nextCursor,'string');
  const second=await get(`/v1/me/notifications?limit=1&cursor=${encodeURIComponent(first.body.nextCursor)}`);
  assert.equal(second.status,200);
  assert.equal(second.body.data.length,1);
  assert.notEqual(first.body.data[0].id,second.body.data[0].id);
  assert(first.body.data[0].ledger>=second.body.data[0].ledger);
  const invalid=await get('/v1/me/notifications?cursor=not-a-valid-cursor');
  assert.equal(invalid.status,400);

  await expect(page.getByText('Page 1')).toBeVisible();
  await expect(page.getByRole('button',{name:'Previous'})).toBeDisabled();
  await expect(page.getByRole('button',{name:'Next'})).toBeEnabled();
  await page.getByRole('button',{name:'Next'}).click();
  await expect(page.getByText('Page 2')).toBeVisible();
  await expect(page.getByRole('button',{name:'Previous'})).toBeEnabled();
  await page.getByRole('button',{name:'Previous'}).click();
  await expect(page.getByText('Page 1')).toBeVisible();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const accessibility=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  assert.deepEqual(accessibility.violations.map(violation=>violation.id),[]);
  assert.deepEqual(errors,[]);
  const evidence={observedAtUtc:new Date().toISOString(),origin,network:'Stellar Testnet',walletBridge:'ISOLATED_NODE_MESSAGE_SIGNER_NOT_INSTALLED_VARIAL',provider:provider.publicKey(),firstEventId:first.body.data[0].id,secondEventId:second.body.data[0].id,hasUnread:first.body.hasUnread,eventMarkerApiPresent:true,apiLimitOne:true,distinctKeysetPages:true,invalidCursorRejected:true,uiNextPrevious:true,mobileOverflow:false,automatedAccessibilityViolations:accessibility.violations.length,pageErrors:errors,noFinancialSignatureOrTransaction:true,passed:true};
  await writeFile('docs/evidence/ui/notifications-pagination-2026-12-20.json',JSON.stringify(evidence,null,2)+'\n');
  console.log(JSON.stringify(evidence));
} finally { await browser.close(); }
