import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';

// Isolated API-status harness for a previously saved public transaction hash.
// This never signs or submits a transaction.
const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const {deploymentId}=JSON.parse(readFileSync('deployments/testnet.json','utf8'));
const address='GA4B4MIYIDM3D5YYM2O3JHJGKLF32Y6BM7DHOOGRGWAJ4VYGB7QIFBZY';
const hash='a'.repeat(64);
const key=`bs-pending:${deploymentId}:${address}:create_direct_job`;
const browser=await chromium.launch({headless:true});
try{
  const context=await browser.newContext();
  let currentAddress=address;
  const page=await context.newPage();
  await page.exposeBinding('__blindSignalRecoveryWallet',async(_source,request)=>{
    if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
    if(request.type==='REQUEST_PUBLIC_KEY')return {publicKey:currentAddress};
    if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:'Test SDF Network ; September 2015'}};
    throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
  });
  await context.addInitScript(({address,key,hash})=>{
    window.freighter=true;
    window.addEventListener('message',event=>{
      const request=event.data;
      if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
      Promise.resolve(window.__blindSignalRecoveryWallet(request))
        .then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin))
        .catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));
    });
    if(!sessionStorage.getItem('bs-test-seeded')){
      sessionStorage.setItem('bs-wallet',address);
      localStorage.setItem(key,JSON.stringify({hash,scope:'service:1'}));
      sessionStorage.setItem('bs-test-seeded','1');
    }
  },{address,key,hash});
  let responseStatus='NOT_FOUND';
  await page.route('**/api/v1/services/1',async route=>{
    const response=await route.fetch();
    const body=await response.json();
    body.data.snapshot.data.observed_at='1';
    await route.fulfill({response,body:JSON.stringify(body)});
  });
  await page.route(`**/api/v1/transactions/${hash}`,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:responseStatus})}));
  await page.goto(origin+'/marketplace/1',{waitUntil:'networkidle'});
  await expect(page.getByText('Snapshot stale / unavailable')).toBeVisible();
  await page.getByRole('button',{name:'1,000 units',exact:true}).click();
  await expect(page.getByRole('button',{name:'Resume transaction'})).toBeEnabled();
  await page.getByRole('button',{name:'Resume transaction'}).click();
  const dialog=page.getByRole('dialog',{name:'Review & purchase'});
  await dialog.getByRole('button',{name:'Check transaction status'}).click();
  await expect(dialog).toContainText('This saved transaction hash is unresolved');
  assert.equal(JSON.parse(await page.evaluate(key=>localStorage.getItem(key),key)).hash,hash);
  responseStatus='FAILED';
  await dialog.getByRole('button',{name:'Check transaction status'}).click();
  await expect(dialog.getByRole('button',{name:'Review current terms'})).toBeEnabled();
  await expect(dialog).toContainText('The contract action did not complete');
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),null);
  await page.evaluate(({key,hash})=>localStorage.setItem(key,JSON.stringify({hash,scope:'service:2'})),{key,hash});
  responseStatus='SUCCESS';
  await page.reload({waitUntil:'networkidle'});
  await page.getByRole('button',{name:'1,000 units',exact:true}).click();
  await expect(page.getByRole('button',{name:'Reconcile pending transaction'})).toBeEnabled();
  await page.getByRole('button',{name:'Reconcile pending transaction'}).click();
  const reloaded=page.waitForEvent('load');
  await page.getByRole('dialog',{name:'Review & purchase'}).getByRole('button',{name:'Check transaction status'}).click();
  await reloaded;
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),null);
  await expect(page).toHaveURL(origin+'/marketplace/1');
  await page.evaluate(({key,hash})=>localStorage.setItem(key,hash),{key,hash});
  responseStatus='NOT_FOUND';
  await page.reload({waitUntil:'networkidle'});
  await page.getByRole('button',{name:'1,000 units',exact:true}).click();
  await expect(page.getByRole('button',{name:'Reconcile pending transaction'})).toBeEnabled();
  await page.evaluate(({key,hash})=>localStorage.setItem(key,JSON.stringify({hash,scope:'service:1',signedXdr:'isolated-fixture'})),{key,hash});
  await page.reload({waitUntil:'networkidle'});
  await page.getByRole('button',{name:'1,000 units',exact:true}).click();
  await page.getByRole('button',{name:'Resume transaction'}).click();
  const retryDialog=page.getByRole('dialog',{name:'Review & purchase'});
  await retryDialog.getByRole('button',{name:'Check transaction status'}).click();
  await expect(retryDialog.getByRole('button',{name:'Resubmit same signed transaction'})).toBeVisible();
  currentAddress='GCC7YKG3TK4Y5OW2X624HIFLLR3I6R7IGRTQGJ64Z6RNTGEZWXIDWI6Z';
  await page.reload({waitUntil:'networkidle'});
  await page.getByRole('button',{name:'1,000 units',exact:true}).click();
  await expect(page.getByRole('button',{name:'Reconcile pending transaction'})).toHaveCount(0);
  assert.equal(JSON.parse(await page.evaluate(key=>localStorage.getItem(key),key)).hash,hash);
  console.log(JSON.stringify({origin,mode:'isolated transaction-status harness with stale snapshot fixture',checks:['Scoped saved hash remains resumable after snapshot expiry','Unknown status retains saved hash','Confirmed failure clears lock and offers fresh review','Other service intent requires reconciliation and does not navigate to a wrong job','Legacy hash remains recoverable without assuming ownership','Signed XDR offers explicit same-transaction retry only after NOT_FOUND','Switching wallets does not attach the prior wallet pending hash to the new wallet'],passed:true},null,2));
  await context.close();
}finally{await browser.close();}
