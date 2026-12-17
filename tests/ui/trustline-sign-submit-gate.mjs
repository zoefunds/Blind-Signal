import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {Account,Asset,Keypair,Operation,TransactionBuilder} from '@stellar/stellar-sdk';
import manifest from '../../deployments/testnet.json' with {type:'json'};

// The signer stays in Node. Every Horizon POST is intercepted before the network.
const origin=process.env.WEB_ORIGIN??'http://localhost:3000';
const signer=Keypair.random(),address=signer.publicKey();
let walletNetwork=manifest.networkPassphrase,signatures=0,posts=0,postedXdr='';
const browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext();
 const page=await context.newPage();
 await page.exposeBinding('__trustlineWallet',async(_source,request)=>{
  if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
  if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:address};
  if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:walletNetwork}};
  if(request.type==='SUBMIT_TRANSACTION'){
   signatures++;
   const tx=TransactionBuilder.fromXDR(request.transactionXdr,manifest.networkPassphrase);
   assert.equal(tx.source,address);
   assert.equal(tx.operations.length,1);
   assert.equal(tx.operations[0].type,'changeTrust');
   assert.equal(tx.operations[0].line.getCode(),'USDC');
   assert.equal(tx.operations[0].line.getIssuer(),manifest.asset.issuer);
   tx.sign(signer);
   return {signedTransaction:tx.toXDR(),signerAddress:address};
  }
  throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
 });
 await context.addInitScript(()=>{
  window.freighter=true;
  window.addEventListener('message',event=>{
   const request=event.data;
   if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
   Promise.resolve(window.__trustlineWallet(request))
    .then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin))
    .catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));
  });
 });
 const pageErrors=[];page.on('pageerror',error=>pageErrors.push(String(error)));
 await page.route(`**/api/v1/wallets/${address}/status`,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({address,exists:true,hasTrustline:false,usdcBalance:'0.0000000',balances:[{asset_type:'native',balance:'10.0000000'}],reserve:{asOfLedger:1,baseReserveStroops:'5000000',feeStroops:'1000',spendableStroops:'90000000',requiredStroops:'5001000',shortfallStroops:'0',canCreateTrustline:true}})}));
 await page.route(`**/accounts/${address}`,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({account_id:address,sequence:'1',balances:[{asset_type:'native',balance:'10.0000000'}]})}));
 await page.route('**/transactions/*',route=>route.fulfill({status:404,contentType:'application/json',body:'{"title":"Resource Missing"}'}));
 await page.route('**/transactions',route=>{
  posts++;postedXdr=new URLSearchParams(route.request().postData()??'').get('tx')??'';
  return route.fulfill({status:503,contentType:'application/json',body:'{"title":"Temporarily unavailable"}'});
 });
 await page.goto(origin+'/onboarding',{waitUntil:'networkidle'});
 await page.locator('#main-content').getByRole('button',{name:'Connect wallet',exact:true}).click();
 await page.getByRole('button',{name:'Review & sign trustline'}).click();
 await expect(page.getByRole('button',{name:'Submit signed trustline on Testnet'})).toBeVisible();
 assert.equal(signatures,1);assert.equal(posts,0);
 const key=`bs-trustline:${address}`;
 const staged=JSON.parse(await page.evaluate(key=>localStorage.getItem(key),key));
 assert.equal(staged.stage,'SIGNED');
 await page.reload({waitUntil:'networkidle'});
 await expect(page.getByRole('button',{name:'Submit signed trustline on Testnet'})).toBeVisible();
 walletNetwork='Public Global Stellar Network ; September 2015';
 await page.getByRole('button',{name:'Submit signed trustline on Testnet'}).click();
 await expect(page.locator('#main-content [role="alert"]')).toContainText('Select Stellar Testnet');
 assert.equal(posts,0);
 assert.equal(JSON.parse(await page.evaluate(key=>localStorage.getItem(key),key)).stage,'SIGNED');
 walletNetwork=manifest.networkPassphrase;
 await page.getByRole('button',{name:'Submit signed trustline on Testnet'}).click();
 await expect.poll(()=>posts).toBe(1);
 assert.equal(postedXdr,staged.signedXdr);
 assert.equal(JSON.parse(await page.evaluate(key=>localStorage.getItem(key),key)).stage,'PENDING');
 const expired=new TransactionBuilder(new Account(address,'2'),{fee:'1000',networkPassphrase:manifest.networkPassphrase})
  .addOperation(Operation.changeTrust({asset:new Asset('USDC',manifest.asset.issuer)})).setTimeout(1).build();
 expired.sign(signer);
 const expiredHash=Buffer.from(expired.hash()).toString('hex');
 await page.evaluate(({key,hash,signedXdr})=>localStorage.setItem(key,JSON.stringify({hash,signedXdr,stage:'SIGNED'})),{key,hash:expiredHash,signedXdr:expired.toXDR()});
 await new Promise(resolve=>setTimeout(resolve,1200));
 await page.reload({waitUntil:'networkidle'});
 await page.getByRole('button',{name:'Reconcile transaction'}).click();
 await expect(page.getByRole('button',{name:'Review & sign trustline'})).toBeVisible();
 assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),null);
 assert.equal(posts,1,'expired signature must not be posted');
 assert.deepEqual(pageErrors,[]);
 console.log(JSON.stringify({origin,mode:'isolated Node signer and intercepted Horizon POST',signatureRequests:signatures,postsBeforeExplicitSubmit:0,wrongNetworkBlocked:true,identicalSignedXdrSubmitted:true,expiredUnsubmittedEnvelopeReleasedAfterHashAndSequenceCheck:true,interceptedPosts:posts,pageErrors,passed:true}));
 await context.close();
}finally{await browser.close();}
