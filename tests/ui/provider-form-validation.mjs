import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import {identity} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const provider=identity('provider-browser');
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:390,height:844}});
const page=await context.newPage();
const walletRequests=[],metadataPosts=[],pageErrors=[];
try {
  await page.exposeBinding('__testProviderWallet',async(_source,request)=>{
    walletRequests.push(request.type);
    if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:provider.publicKey()};
    if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
    if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
    if(request.type==='SUBMIT_BLOB'){
      assert.equal(request.accountToSign,provider.publicKey());
      const digest=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(request.blob)])).digest();
      return {signedBlob:Buffer.from(provider.sign(digest)).toString('base64'),signerAddress:provider.publicKey()};
    }
    throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
  });
  await context.addInitScript(()=>{
    window.freighter=true;
    window.addEventListener('message',event=>{
      const request=event.data;
      if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
      Promise.resolve(window.__testProviderWallet(request)).then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin)).catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));
    });
  });
  page.on('pageerror',error=>pageErrors.push(error.message));
  page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/api/v1/metadata'))metadataPosts.push(request.url());});
  await page.goto(`${origin}/provider/services/new`,{waitUntil:'networkidle'});
  await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
  await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).click();
  await expect(page.getByRole('heading',{name:'Step 1 of 3 · Template & scope'})).toBeVisible({timeout:30000});

  await page.getByLabel('Exact SKU').fill('BS-SENSOR-01');
  await page.getByLabel('16 fixed slot labels').fill(Array.from({length:16},()=> 'same-slot').join('\n'));
  await page.getByRole('button',{name:'Continue'}).click();
  await expect(page.getByRole('alert').filter({hasText:'16 unique slot labels'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Step 1 of 3 · Template & scope'})).toBeVisible();
  await page.getByLabel('16 fixed slot labels').fill(Array.from({length:16},(_,i)=>`slot-${i}`).join('\n'));
  await page.getByRole('button',{name:'Continue'}).click();
  await expect(page.getByRole('heading',{name:'Step 2 of 3 · Policy & public metadata'})).toBeVisible();

  await page.getByLabel('Public service title').fill('Synthetic inventory check');
  await page.getByLabel('Price (test USDC)').fill('0.12345678');
  await page.getByRole('button',{name:'Continue'}).click();
  await expect(page.getByRole('alert').filter({hasText:'at most seven decimal places'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Step 2 of 3 · Policy & public metadata'})).toBeVisible();
  await page.getByLabel('Price (test USDC)').fill('0.50');
  await page.getByLabel('Approved thresholds').fill('100, 100');
  await page.getByRole('button',{name:'Continue'}).click();
  await expect(page.getByRole('alert').filter({hasText:'strictly increasing'})).toBeVisible();
  await page.getByLabel('Approved thresholds').fill('100, 500, 1000');
  await page.getByRole('button',{name:'Continue'}).click();
  await expect(page.getByRole('heading',{name:'Step 3 of 3 · Review immutable terms'})).toBeVisible();
  await expect(page.getByText('Synthetic inventory check')).toBeVisible();
  assert.equal(metadataPosts.length,0,'validation and review must not publish metadata');
  assert.equal(walletRequests.filter(request=>request==='SUBMIT_TRANSACTION').length,0,'validation and review must not sign a transaction');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(pageErrors,[]);
  const report={observedAtUtc:new Date().toISOString(),origin,network:'Stellar Testnet',scope:'HOSTED_PROVIDER_FORM_WITH_ISOLATED_MESSAGE_SIGNER',checks:['duplicate 16-slot labels blocked at first step','eight-decimal USDC price blocked at policy step','duplicate tiers blocked at policy step','valid terms reach immutable review'],metadataPosts:0,transactionSigningRequests:0,noMobileOverflow:true,pageErrors,passed:true};
  await writeFile('docs/evidence/ui/provider-form-validation-2026-12-19.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
}finally{await browser.close();}
