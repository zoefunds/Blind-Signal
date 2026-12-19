import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import {Keypair,TransactionBuilder} from '@stellar/stellar-sdk';
import {identity} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const owner=identity('buyer');
const agentAddress=Keypair.random().publicKey();
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:390,height:844}});
const page=await context.newPage();
const walletRequests=[],pageErrors=[];
let sendAttempts=0;
try {
  await page.route(url=>url.hostname==='soroban-testnet.stellar.org',async route=>{
    if(route.request().postData()?.includes('sendTransaction')){sendAttempts++;await route.abort();}
    else await route.continue();
  });
  await page.exposeBinding('__vaultReloadWallet',async(_source,request)=>{
    walletRequests.push(request.type);
    if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:owner.publicKey()};
    if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
    if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
    if(request.type==='SUBMIT_TRANSACTION'){
      assert.equal(request.accountToSign,owner.publicKey());
      assert.equal(request.networkPassphrase,manifest.networkPassphrase);
      const transaction=TransactionBuilder.fromXDR(request.transactionXdr,manifest.networkPassphrase);
      transaction.sign(owner);
      return {signedTransaction:transaction.toXDR(),signerAddress:owner.publicKey()};
    }
    throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
  });
  await context.addInitScript(()=>{
    window.freighter=true;
    window.addEventListener('message',event=>{
      const request=event.data;
      if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
      Promise.resolve(window.__vaultReloadWallet(request)).then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin)).catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));
    });
  });
  page.on('pageerror',error=>pageErrors.push(error.message));
  await page.goto(`${origin}/agents/new`,{waitUntil:'networkidle',timeout:90000});
  await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
  await expect(page.getByRole('button',{name:'Create & fund vault'})).toBeDisabled();
  await page.getByLabel('Dedicated agent public address').fill(agentAddress);
  await page.locator('.check-row input[type="checkbox"]').first().check();
  await page.getByLabel('Policy expires (your local time)').fill(new Date(Date.now()+86_400_000).toISOString().slice(0,16));
  await page.getByRole('button',{name:'Review policy'}).click();
  await expect(page.getByRole('heading',{name:'Ready for wallet review'})).toBeVisible();
  await page.getByRole('button',{name:'Create & fund vault'}).click();
  const dialog=page.getByRole('dialog',{name:'Create & fund vault'});
  await expect(dialog.getByRole('button',{name:'Review in wallet & sign'})).toBeEnabled({timeout:45000});
  await expect(dialog.locator('.details div').filter({has:page.getByText('Deposit',{exact:true})}).locator('dd')).toHaveText('2.00 test USDC');
  await dialog.getByRole('button',{name:'Review in wallet & sign'}).click();
  await expect(dialog.getByRole('button',{name:'Submit signed transaction on Testnet'})).toBeEnabled({timeout:30000});
  assert.equal(sendAttempts,0);
  await page.reload({waitUntil:'networkidle'});
  await expect(page.getByRole('heading',{name:'Wallet action'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Review signed transaction'})).toBeVisible();
  await page.getByRole('button',{name:'Review signed transaction'}).click();
  const restored=page.getByRole('dialog',{name:'Create & fund vault'});
  await expect(restored.getByRole('button',{name:'Submit signed transaction on Testnet'})).toBeEnabled({timeout:30000});
  await expect(restored.locator('.details div').filter({has:page.getByText('Deposit',{exact:true})}).locator('dd')).toHaveText('2.00 test USDC');
  await expect(restored.locator('.details div').filter({has:page.getByText('Per-query cap',{exact:true})}).locator('dd')).toHaveText('0.5 test USDC');
  await expect(restored.locator('.details div').filter({has:page.getByText('Lifetime gross cap',{exact:true})}).locator('dd')).toHaveText('5.00 test USDC');
  await expect(restored.locator('.details div').filter({has:page.getByText('Approved services',{exact:true})}).locator('dd')).not.toBeEmpty();
  await expect(restored.locator('.details div').filter({has:page.getByText('Policy expiry',{exact:true})}).locator('dd')).toContainText('Z');
  assert.equal(walletRequests.filter(request=>request==='SUBMIT_TRANSACTION').length,1);
  assert.equal(sendAttempts,0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(pageErrors,[]);
  const report={observedAtUtc:new Date().toISOString(),origin,network:'Stellar Testnet',scope:'HOSTED_VAULT_REVIEW_WITH_ISOLATED_OWNER_SIGNER_AND_BLOCKED_SEND',signedVaultResumableAfterReload:true,depositAtomic:'20000000',perJobCapAtomic:'5000000',grossCapAtomic:'50000000',approvedServicesAndExpiryVisible:true,transactionSigningRequests:1,sendAttempts:0,transactionsSubmitted:0,noMobileOverflow:true,pageErrors,passed:true};
  await writeFile('docs/evidence/ui/vault-signed-reload-2026-12-19.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
}finally{await browser.close();}
