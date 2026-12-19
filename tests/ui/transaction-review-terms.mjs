import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import {TransactionBuilder} from '@stellar/stellar-sdk';
import {identity} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const provider=identity('provider-browser');
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:390,height:844}});
const page=await context.newPage();
const requests=[],pageErrors=[];
let sendAttempts=0;
try {
  await page.route(url=>url.hostname==='soroban-testnet.stellar.org',async route=>{
    if(route.request().postData()?.includes('sendTransaction')){sendAttempts++;await route.abort();}
    else await route.continue();
  });
  await page.exposeBinding('__reviewWallet',async(_source,request)=>{
    requests.push(request.type);
    if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:provider.publicKey()};
    if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
    if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
    if(request.type==='SUBMIT_BLOB'){
      const digest=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(request.blob)])).digest();
      return {signedBlob:Buffer.from(provider.sign(digest)).toString('base64'),signerAddress:provider.publicKey()};
    }
    if(request.type==='SUBMIT_TRANSACTION'){
      assert.equal(request.accountToSign,provider.publicKey());
      assert.equal(request.networkPassphrase,manifest.networkPassphrase);
      const signed=TransactionBuilder.fromXDR(request.transactionXdr,manifest.networkPassphrase);
      signed.sign(provider);
      return {signedTransaction:signed.toXDR(),signerAddress:provider.publicKey()};
    }
    throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
  });
  await context.addInitScript(()=>{
    window.freighter=true;
    window.addEventListener('message',event=>{
      const request=event.data;
      if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
      Promise.resolve(window.__reviewWallet(request)).then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin)).catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));
    });
  });
  page.on('pageerror',error=>pageErrors.push(error.message));
  await page.goto(`${origin}/provider/services/7`,{waitUntil:'networkidle',timeout:90000});
  await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
  await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).click();
  await expect(page.getByText('Future query price')).toBeVisible({timeout:30000});
  await page.getByLabel('New price (test USDC)').fill('0.5000001');
  await page.getByRole('button',{name:'Update future price'}).click();
  const dialog=page.getByRole('dialog',{name:'Update future price'});
  await expect(dialog.getByRole('button',{name:'Review in wallet & sign'})).toBeEnabled({timeout:45000});
  await expect(dialog.locator('.details div').filter({has:page.getByText('Future price',{exact:true})}).locator('dd')).toHaveText('0.5000001 test USDC');
  await expect(dialog.locator('.details div').filter({has:page.getByText('Target ID',{exact:true})}).locator('dd')).toHaveText('7');
  await dialog.getByRole('button',{name:'Review in wallet & sign'}).click();
  await expect(dialog.getByRole('button',{name:'Submit signed transaction on Testnet'})).toBeEnabled({timeout:30000});
  assert.equal(sendAttempts,0,'signature must not submit automatically');
  await page.reload({waitUntil:'networkidle'});
  await page.getByRole('button',{name:'Review signed transaction'}).click();
  const restored=page.getByRole('dialog',{name:'Update future price'});
  await expect(restored.getByRole('button',{name:'Submit signed transaction on Testnet'})).toBeEnabled();
  await expect(restored).toContainText('current service or form values may differ');
  await expect(restored.locator('.details div').filter({has:page.getByText('Future price',{exact:true})}).locator('dd')).toHaveText('0.5000001 test USDC');
  await expect(restored.locator('.details div').filter({has:page.getByText('Signed network fee',{exact:true})}).locator('dd')).toContainText('XLM');
  assert.equal(requests.filter(request=>request==='SUBMIT_TRANSACTION').length,1);
  assert.equal(sendAttempts,0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(pageErrors,[]);
  const report={observedAtUtc:new Date().toISOString(),origin,network:'Stellar Testnet',scope:'HOSTED_PROVIDER_PRICE_REVIEW_WITH_ISOLATED_NODE_SIGNER_AND_INTERCEPTED_RPC_SEND',serviceId:'7',reviewedFuturePriceAtomic:'5000001',signedFuturePriceRemainedAfterReload:true,transactionSigningRequests:1,sendAttempts:0,transactionsSubmitted:0,noMobileOverflow:true,pageErrors,passed:true};
  await writeFile('docs/evidence/ui/transaction-review-terms-2026-12-19.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
}finally{await browser.close();}
