import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {chromium, expect} from '@playwright/test';
import {identity} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const origin=process.env.WEB_ORIGIN??'http://localhost:3000';
const provider=identity('provider-browser');
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:390,height:844}});
const page=await context.newPage();
const requests=[];
let providerStatus=503;
try {
  await page.exposeBinding('__testProviderWallet',async(_source,request)=>{
    requests.push(request.type);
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
  await page.route(`${origin}/api/v1/providers/${provider.publicKey()}`,route=>route.fulfill({status:providerStatus,contentType:'application/json',body:JSON.stringify({error:{code:providerStatus===404?'CHAIN_READ_FAILED':'RPC_UNAVAILABLE',message:providerStatus===404?'CHAIN_READ_FAILED:HostError: Error(Contract, #1)':'Service temporarily unavailable. Retry after checking network status.'}})}));
  await page.goto(`${origin}/provider`,{waitUntil:'networkidle'});
  await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
  await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).click();
  await expect(page.getByRole('alert').filter({hasText:'Service temporarily unavailable'})).toBeVisible({timeout:30000});
  await expect(page.getByRole('button',{name:'Register provider'})).toHaveCount(0);
  providerStatus=404;
  await page.getByRole('alert').filter({hasText:'Service temporarily unavailable'}).getByRole('button',{name:'Try again'}).click();
  await expect(page.getByRole('button',{name:'Register provider'})).toBeVisible({timeout:30000});
  assert(!requests.includes('SUBMIT_TRANSACTION'),'read-only check must never sign a transaction');
  const report={observedAtUtc:new Date().toISOString(),origin,network:'Stellar Testnet',scope:origin.includes('localhost')?'LOCAL_WEB_AND_API_WITH_ISOLATED_PROVIDER_LOOKUP_RESPONSES':'HOSTED_FRONTEND_WITH_ISOLATED_PROVIDER_LOOKUP_RESPONSES',checks:['503 provider lookup shows retry without registration action','404 unregistered provider lookup offers registration'],walletBridge:'ISOLATED_MESSAGE_SIGNER',transactionSigningRequests:0,passed:true};
  await writeFile('docs/evidence/ui/provider-registration-error-2026-12-18.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
} finally {
  await browser.close();
}
