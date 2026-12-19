import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {Account,Operation,TransactionBuilder} from '@stellar/stellar-sdk';
import {identity} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

// Isolated Node-held signer. The RPC send method is blocked at the browser boundary.
// This test signs a real Testnet-shaped transaction but never broadcasts it.
const buyer=identity('buyer');
const origin=process.env.WEB_ORIGIN??'http://localhost:3000';
const browser=await chromium.launch({headless:true});
let signingRequests=0,sendRequests=0,signedHash='',walletNetwork=manifest.networkPassphrase;
try{
 const context=await browser.newContext();
 const page=await context.newPage();
 await page.route(url=>url.hostname==='soroban-testnet.stellar.org',async route=>{
  if(route.request().postData()?.includes('sendTransaction')){
   sendRequests++;
   await route.abort();
  }else await route.continue();
 });
 await page.exposeBinding('__signedGateWallet',async(_source,request)=>{
  if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:buyer.publicKey()};
  if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
  if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:walletNetwork}};
  if(request.type==='SUBMIT_TRANSACTION'){
   signingRequests++;
   assert.equal(request.accountToSign,buyer.publicKey());
   assert.equal(request.networkPassphrase,manifest.networkPassphrase);
   const tx=TransactionBuilder.fromXDR(request.transactionXdr,manifest.networkPassphrase);
   signedHash=Buffer.from(tx.hash()).toString('hex');
   tx.sign(buyer);
   return {signedTransaction:tx.toXDR(),signerAddress:buyer.publicKey()};
  }
  throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
 });
 await context.addInitScript(()=>{
  window.freighter=true;
  window.addEventListener('message',event=>{
   const request=event.data;
   if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
   Promise.resolve(window.__signedGateWallet(request))
    .then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin))
    .catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));
  });
 });
 await page.goto(origin+'/marketplace/1',{waitUntil:'networkidle'});
 await page.getByRole('button',{name:'Connect wallet',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'Connect your wallet'})).toBeHidden();
 await page.getByRole('button',{name:'1,000 units',exact:true}).click();
 await page.getByRole('button',{name:'Review & purchase'}).click();
 const dialog=page.getByRole('dialog',{name:'Review & purchase'});
 await expect(dialog.getByRole('button',{name:'Review in wallet & sign'})).toBeEnabled({timeout:45000});
 await expect(dialog.locator('.details div').filter({has:page.getByText('Escrow',{exact:true})}).locator('dd')).toHaveText('0.5 test USDC');
 await dialog.getByRole('button',{name:'Review in wallet & sign'}).click();
 await expect(dialog.getByRole('button',{name:'Submit signed transaction on Testnet'})).toBeVisible({timeout:45000});
 assert.equal(signingRequests,1);
 assert.equal(sendRequests,0);
 assert(signedHash);
 await expect(page).toHaveURL(origin+'/marketplace/1');
 const key=`bs-pending:${manifest.deploymentId}:${buyer.publicKey()}:create_direct_job`;
 let staged=JSON.parse(await page.evaluate(key=>localStorage.getItem(key),key));
 assert.equal(staged.hash,signedHash);
 assert.equal(staged.stage,'SIGNED');
 await page.reload({waitUntil:'networkidle'});
 await page.getByRole('button',{name:'1,000 units',exact:true}).click();
 await page.getByRole('button',{name:'Review signed transaction'}).click();
 const restored=page.getByRole('dialog',{name:'Review & purchase'});
 await expect(restored.getByRole('button',{name:'Submit signed transaction on Testnet'})).toBeEnabled();
 await expect(restored).toContainText('current service or form values may differ');
 await expect(restored.locator('.details div').filter({has:page.getByText('Escrow',{exact:true})}).locator('dd')).toHaveText('0.5 test USDC');
 await expect(restored.locator('.details div').filter({has:page.getByText('Signed network fee',{exact:true})}).locator('dd')).toContainText('XLM');
 walletNetwork='Public Global Stellar Network ; September 2015';
 await restored.getByRole('button',{name:'Submit signed transaction on Testnet'}).click();
 await expect(restored).toContainText('Select Stellar Testnet');
 assert.equal(JSON.parse(await page.evaluate(key=>localStorage.getItem(key),key)).stage,'SIGNED');
 assert.equal(sendRequests,0);
 walletNetwork=manifest.networkPassphrase;
 await restored.getByRole('button',{name:'Check if safe to discard'}).click();
 await expect(restored).toContainText('can still execute');
 assert.equal(JSON.parse(await page.evaluate(key=>localStorage.getItem(key),key)).stage,'SIGNED');
 assert.equal(sendRequests,0);
 await restored.getByRole('button',{name:'Submit signed transaction on Testnet'}).click();
 await expect(restored).toContainText('This saved transaction hash is unresolved',{timeout:30000});
 await expect.poll(()=>sendRequests,{timeout:30000}).toBe(1);
 assert.equal(sendRequests,1,`exactly one send RPC must follow the separate Submit click; dialog=${await restored.innerText()}`);
 staged=JSON.parse(await page.evaluate(key=>localStorage.getItem(key),key));
 assert.equal(staged.stage,'PENDING');
 assert.equal(staged.hash,signedHash);
 const expired=new TransactionBuilder(new Account(buyer.publicKey(),'999999999999'),{fee:'1000',networkPassphrase:manifest.networkPassphrase})
  .addOperation(Operation.manageData({name:'expired-signed-intent',value:'1'})).setTimebounds(0,Math.floor(Date.now()/1000)-120).build();
 expired.sign(buyer);
 const expiredHash=Buffer.from(expired.hash()).toString('hex');
 await context.route(url=>url.pathname===`/api/v1/transactions/${expiredHash}`,route=>route.fulfill({status:200,contentType:'application/json',body:'{"status":"NOT_FOUND"}'}));
 await context.route(url=>url.pathname===`/transactions/${expiredHash}`,route=>route.fulfill({status:404,contentType:'application/json',body:'{"title":"Resource Missing"}'}));
 await context.route(url=>url.pathname===`/accounts/${buyer.publicKey()}`,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({account_id:buyer.publicKey(),sequence:'1',balances:[{asset_type:'native',balance:'10.0000000'}]})}));
 await page.evaluate(({key,hash,signedXdr,scope})=>localStorage.setItem(key,JSON.stringify({hash,signedXdr,scope,stage:'SIGNED'})),{key,hash:expiredHash,signedXdr:expired.toXDR(),scope:staged.scope});
 await page.reload({waitUntil:'networkidle'});
 await page.getByRole('button',{name:'1,000 units',exact:true}).click();
 await page.getByRole('button',{name:'Review signed transaction'}).click();
 const expiredDialog=page.getByRole('dialog',{name:'Review & purchase'});
 await expect(expiredDialog.getByRole('button',{name:'Submit signed transaction on Testnet'})).toBeDisabled();
 await expect(expiredDialog).toContainText('could not be validated for this wallet and action');
 await expiredDialog.getByRole('button',{name:'Check if safe to discard'}).click();
 await expect(expiredDialog).toBeHidden().catch(async error=>{console.error('safe-discard-error',await expiredDialog.locator('[role="alert"]').allTextContents());throw error;});
 assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),null);
 assert.equal(sendRequests,1,'safe expiry release must not broadcast');
 const secondResponse=await fetch(`${manifest.rpcUrl}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getTransaction',params:{hash:signedHash}})});
 assert.equal((await secondResponse.json()).result.status,'NOT_FOUND');
 console.log(JSON.stringify({origin,mode:'isolated Node-held signer; sendTransaction blocked by browser route',signingRequests,sendRequests,stagedAfterReload:true,signedEscrowVisibleAfterReload:true,wrongMethodSignedXdrDisabled:true,wrongNetworkAfterSigningBlocked:true,earlyDiscardBlocked:true,expiredHashAndSequenceCheckedBeforeRelease:true,explicitSubmitAttempted:true,unbroadcastHash:signedHash,rpcStatus:'NOT_FOUND',passed:true}));
 await context.close();
}finally{await browser.close();}
