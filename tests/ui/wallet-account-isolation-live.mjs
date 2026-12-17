import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import {identity} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const buyer=identity('buyer'),provider=identity('provider');
const browser=await chromium.launch({headless:true});
const walletRequests=[],pageErrors=[];
let currentWallet=buyer;
try{
 const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
 const page=await context.newPage();
 page.on('pageerror',error=>pageErrors.push(error.message));
 await page.exposeBinding('__blindSignalIsolationBridge',async(_source,request)=>{
  walletRequests.push(request.type);
  if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:currentWallet.publicKey()};
  if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
  if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
  if(request.type==='SUBMIT_BLOB'){
   assert.equal(request.accountToSign,currentWallet.publicKey());
   assert.equal(request.networkPassphrase,manifest.networkPassphrase);
   const digest=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(request.blob)])).digest();
   return {signedBlob:Buffer.from(currentWallet.sign(digest)).toString('base64'),signerAddress:currentWallet.publicKey()};
  }
  throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
 });
 await context.addInitScript(()=>{
  window.freighter=true;
  window.addEventListener('message',event=>{
   const request=event.data;
   if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
   Promise.resolve(window.__blindSignalIsolationBridge(request))
    .then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin))
    .catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));
  });
 });
 async function exportProfile(){
  const promise=page.waitForEvent('download');
  await page.getByRole('button',{name:'Export preferences'}).click();
  const download=await promise;
  return JSON.parse(await readFile(await download.path(),'utf8'));
 }
 await page.goto(`${origin}/profile`,{waitUntil:'networkidle',timeout:90000});
 await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
 await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).click();
 await expect(page.getByRole('button',{name:'Export preferences'})).toBeVisible();
 assert.equal((await exportProfile()).address,buyer.publicKey());
 await page.goto(`${origin}/notifications`,{waitUntil:'networkidle'});
 await expect(page.getByRole('heading',{name:'Notifications'})).toBeVisible();

 await page.route('**/api/v1/services/1',async route=>{
  const response=await route.fetch();
  const body=await response.json();
  body.data.snapshot.data.observed_at=String(Math.floor(Date.now()/1000));
  await route.fulfill({response,body:JSON.stringify(body)});
 });
 await page.goto(`${origin}/marketplace/1`,{waitUntil:'networkidle'});
 currentWallet=provider;
 await page.getByRole('button',{name:'1,000 units',exact:true}).click();
 await page.getByRole('button',{name:'Review & purchase'}).click();
 await expect(page.getByRole('dialog',{name:'Review & purchase'})).toContainText('Your wallet account changed. Review the action again.');
 const storage=await page.evaluate(()=>({wallet:sessionStorage.getItem('bs-wallet'),csrf:sessionStorage.getItem('bs-csrf')}));
 assert.equal(storage.wallet,provider.publicKey());
 assert.equal(storage.csrf,null);
 assert(!walletRequests.includes('SUBMIT_TRANSACTION'));

 await page.goto(`${origin}/profile`,{waitUntil:'networkidle'});
 await expect(page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'})).toBeVisible();
 let releaseProfile,profileRequestStarted;
 const started=new Promise(resolve=>{profileRequestStarted=resolve;});
 await page.route('**/api/v1/me',async route=>{
  if(route.request().method()==='GET'&&currentWallet===provider){
   profileRequestStarted();
   await new Promise(resolve=>{releaseProfile=resolve;});
  }
  await route.continue();
 });
 await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).click();
 await Promise.race([started,new Promise((_,reject)=>setTimeout(()=>reject(new Error('PROVIDER_PROFILE_REQUEST_MISSING')),30000))]);
 await expect(page.getByRole('button',{name:'Export preferences'})).toHaveCount(0);
 releaseProfile();
 await expect(page.getByRole('button',{name:'Export preferences'})).toBeVisible({timeout:30000});
 assert.equal((await exportProfile()).address,provider.publicKey());
 currentWallet=buyer;
 await page.reload({waitUntil:'networkidle'});
 await expect(page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Export preferences'})).toHaveCount(0);
 const restored=await page.evaluate(()=>({wallet:sessionStorage.getItem('bs-wallet'),csrf:sessionStorage.getItem('bs-csrf')}));
 assert.equal(restored.wallet,buyer.publicKey());
 assert.equal(restored.csrf,null);
 await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).click();
 await expect(page.getByRole('button',{name:'Export preferences'})).toBeVisible({timeout:30000});
 assert.equal((await exportProfile()).address,buyer.publicKey());
 await page.getByRole('button',{name:'Disconnect wallet'}).click();
 await expect(page.locator('#main-content').getByRole('button',{name:'Connect wallet'})).toBeVisible();
 assert.equal((await page.request.get(`${origin}/api/v1/auth/session`)).status(),401);
 assert.deepEqual(pageErrors,[]);
 const evidence={observedAtUtc:new Date().toISOString(),origin,network:'Stellar Testnet',walletBridge:'ISOLATED_NODE_MESSAGE_SIGNERS_NOT_INSTALLED_EXTENSION',buyerAddress:buyer.publicKey(),providerAddress:provider.publicKey(),checks:['Buyer profile loaded through actual hosted API session','Account switch detected before transaction signing','Stored CSRF cleared and authenticated view gated','Prior profile cache absent while second account fetch pending','Second exported profile belongs to second authenticated address','After reload, saved provider address was revalidated against buyer extension address before authenticated controls rendered','Old CSRF token cleared on reload; buyer reauthenticated and exported only its own profile','Server session revoked on logout'],walletRequestTypes:[...new Set(walletRequests)],transactionSigningRequests:walletRequests.filter(type=>type==='SUBMIT_TRANSACTION').length,pageErrors,passed:true};
 await writeFile('docs/evidence/ui/wallet-account-isolation-reload-2026-12-17.json',JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
}finally{await browser.close();}
