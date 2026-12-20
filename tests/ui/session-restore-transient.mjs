import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium,expect} from '@playwright/test';
import {identity,json} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const key=identity('buyer');
let messageSignatures=0,transactionSignatures=0,sessionChecks=0,transientFailures=0;
const browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext({viewport:{width:390,height:844}});
 await context.exposeBinding('__sessionWallet',async(_source,request)=>{
  if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
  if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:key.publicKey()};
  if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
  if(request.type==='SUBMIT_BLOB'){
   messageSignatures++;
   const hash=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(request.blob)])).digest();
   return {signedBlob:Buffer.from(key.sign(hash)).toString('base64'),signerAddress:key.publicKey()};
  }
  if(request.type==='SUBMIT_TRANSACTION')transactionSignatures++;
  throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
 });
 await context.addInitScript(()=>{
  window.freighter=true;
  window.addEventListener('message',event=>{
   const request=event.data;if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
   Promise.resolve(window.__sessionWallet(request))
    .then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin))
    .catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));
  });
 });
 const page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(String(error)));
 await page.goto(origin+'/profile',{waitUntil:'networkidle'});
 await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
 await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).first().click();
 await expect(page.locator('#main-content').getByText('Wallet ownership verified')).toBeVisible();
 assert.equal(messageSignatures,1);
 await page.route('**/api/v1/auth/session',async route=>{
  sessionChecks++;
  if(transientFailures++===0)await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'RPC_UNAVAILABLE'}})});
  else await route.continue();
 });
 await page.reload({waitUntil:'networkidle'});
 await expect(page.locator('#main-content').getByText('Wallet ownership verified')).toBeVisible();
 assert.equal(sessionChecks,2);
 assert.equal(messageSignatures,1);
 await page.unroute('**/api/v1/auth/session');
 sessionChecks=0;
 await page.route('**/api/v1/auth/session',async route=>{
  sessionChecks++;
  await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'RPC_UNAVAILABLE'}})});
 });
 await page.reload({waitUntil:'networkidle'});
 await expect(page.getByText('Session check unavailable')).toBeVisible();
 await expect(page.getByRole('button',{name:'Retry session check'})).toBeVisible();
 assert.equal(await page.getByRole('button',{name:'Sign in with wallet'}).count(),0);
 assert.equal(sessionChecks,3);
 await page.unroute('**/api/v1/auth/session');
 await page.getByRole('button',{name:'Retry session check'}).click();
 await expect(page.locator('#main-content').getByText('Wallet ownership verified')).toBeVisible();
 sessionChecks=0;let limited=false;
 await page.route('**/api/v1/auth/session',async route=>{
  sessionChecks++;
  if(!limited){limited=true;await route.fulfill({status:429,contentType:'application/json',body:JSON.stringify({error:{code:'RATE_LIMIT'}})});}
  else await route.continue();
 });
 await page.reload({waitUntil:'networkidle'});
 await expect(page.locator('#main-content').getByText('Wallet ownership verified')).toBeVisible();
 assert.equal(sessionChecks,2);
 await page.unroute('**/api/v1/auth/session');
 assert.equal(messageSignatures,1);assert.equal(transactionSignatures,0);
 assert.deepEqual(errors,[]);
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
 assert.equal(overflow,false);
 const report={origin,network:'Stellar Testnet',mode:'ISOLATED_MESSAGE_SIGNER_AND_SESSION_503_429_INJECTION',oneFailureRetried:true,sustainedFailureChecks:3,explicitRetryRestored:true,oneRateLimitRetried:true,messageSignatures,transactionSignatures,overflow,pageErrors:errors,passed:true};
 json('docs/evidence/ui/session-restore-transient-2026-12-20.json',report);
 console.log(JSON.stringify(report));
 await context.close();
}finally{await browser.close();}
