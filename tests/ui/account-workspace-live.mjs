import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import {identity} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const origin='https://blind-signal.vercel.app',buyer=identity('buyer');
const browser=await chromium.launch({headless:true});
const checks=[],errors=[],walletRequests=[];
let authenticated=false,baseline=null,restored=false;
try{
 const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
 const page=await context.newPage();
 page.on('pageerror',error=>errors.push(error.message));
 await page.exposeBinding('__blindSignalAccountBridge',async(_source,request)=>{
  walletRequests.push(request.type);
  if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:buyer.publicKey()};
  if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
  if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
  if(request.type==='SUBMIT_BLOB'){
   assert.equal(request.accountToSign,buyer.publicKey());assert.equal(request.networkPassphrase,manifest.networkPassphrase);
   const digest=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(request.blob)])).digest();
   return {signedBlob:Buffer.from(buyer.sign(digest)).toString('base64'),signerAddress:buyer.publicKey()};
  }
  throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
 });
 await context.addInitScript(()=>{window.freighter=true;window.addEventListener('message',event=>{const request=event.data;if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;Promise.resolve(window.__blindSignalAccountBridge(request)).then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin)).catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));});});
 async function profile(){const response=await page.request.get(`${origin}/api/v1/me`);assert.equal(response.status(),200);return response.json();}
 async function csrf(){return page.evaluate(()=>sessionStorage.getItem('bs-csrf'));}
 async function restore(){
  if(!authenticated||!baseline||restored)return;
  const response=await page.request.patch(`${origin}/api/v1/me`,{headers:{'x-csrf-token':await csrf(),'origin':origin},data:{display_name:baseline.display_name,bio:baseline.bio,reduced_motion:baseline.reduced_motion,compact_tables:baseline.compact_tables}});
  assert.equal(response.status(),200,'restore original profile and settings');
  const current=await profile();
  for(const key of ['display_name','bio','reduced_motion','compact_tables'])assert.equal(current[key],baseline[key]);
  restored=true;
 }
 try{
  const response=await page.goto(`${origin}/profile`,{waitUntil:'networkidle',timeout:90_000});assert.equal(response.status(),200);
  await expect(page.locator('#main-content').getByRole('button',{name:'Connect wallet'})).toBeVisible();
  await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
  await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).click();
  await expect(page.getByLabel('Display name')).toBeVisible({timeout:30_000});
  authenticated=true;baseline=await profile();
  assert.equal(baseline.address,buyer.publicKey());
  checks.push('Hosted wallet challenge authenticated the test address with a real signed message');

  const noCsrf=await page.request.patch(`${origin}/api/v1/me`,{headers:{origin},data:{display_name:baseline.display_name,bio:baseline.bio,reduced_motion:baseline.reduced_motion,compact_tables:baseline.compact_tables}});
  assert.equal(noCsrf.status(),403,'profile writes require CSRF token');
  checks.push('Authenticated profile mutation without CSRF was denied');

  const label='BlindSignal Testnet UI check';
  await page.getByLabel('Display name').fill(label);
  await page.getByLabel('Bio').fill('Synthetic Testnet workspace interaction check.');
  await page.getByRole('button',{name:'Save changes'}).click();
  await expect.poll(async()=>(await profile()).display_name,{timeout:30_000}).toBe(label);
  await page.reload({waitUntil:'networkidle'});
  await expect(page.getByLabel('Display name')).toHaveValue(label);
  const exportPromise=page.waitForEvent('download');
  await page.getByRole('button',{name:'Export preferences'}).click();
  const downloaded=await exportPromise;
  assert.equal(downloaded.suggestedFilename(),'blindsignal-profile.json');
  const exported=JSON.parse(await readFile(await downloaded.path(),'utf8'));
  assert.equal(exported.display_name,label);
  checks.push('Profile save persists through reload and exports actual saved preferences');

  await page.goto(`${origin}/settings`,{waitUntil:'networkidle'});
  await expect(page.getByText('Wallet ownership verified')).toBeVisible();
  const reduce=page.getByRole('checkbox',{name:/Reduce interface motion/}),compact=page.getByRole('checkbox',{name:'Compact data tables'});
  await reduce.setChecked(!baseline.reduced_motion);await compact.setChecked(!baseline.compact_tables);
  await page.getByRole('button',{name:'Save changes'}).click();
  await expect.poll(async()=>(await profile()).reduced_motion,{timeout:30_000}).toBe(!baseline.reduced_motion);
  await page.reload({waitUntil:'networkidle'});
  await expect(reduce).toBeChecked({checked:!baseline.reduced_motion});
  await expect(compact).toBeChecked({checked:!baseline.compact_tables});
  assert.equal(await page.locator('html').getAttribute('data-reduced-motion'),String(!baseline.reduced_motion));
  assert.equal(await page.locator('html').getAttribute('data-compact'),String(!baseline.compact_tables));
  checks.push('Accessibility settings persist and update rendered document state');

  await page.goto(`${origin}/notifications`,{waitUntil:'networkidle'});
  const notificationResponse=await page.request.get(`${origin}/api/v1/me/notifications`);assert.equal(notificationResponse.status(),200);
  const before=await notificationResponse.json();assert(before.data.length>0,'Buyer must have real Testnet job events');
  const maxLedger=Math.max(...before.data.map(row=>row.ledger));
  const mark=page.getByRole('button',{name:'Mark all as read'});
  if(maxLedger>before.readThroughLedger){
   await expect(mark).toBeEnabled();
   const readResponsePromise=page.waitForResponse(response=>response.url().includes('/v1/me/notifications/read')&&response.request().method()==='POST');
   await mark.click();
   const readResponse=await readResponsePromise;
   assert.equal(readResponse.status(),200,`mark notifications read API status ${readResponse.status()}: ${(await readResponse.text()).slice(0,300)}`);
   await expect.poll(async()=>{const r=await page.request.get(`${origin}/api/v1/me/notifications`);return (await r.json()).readThroughLedger;},{timeout:30_000}).toBeGreaterThanOrEqual(maxLedger);
   await expect(mark).toBeDisabled();
   checks.push('Real buyer job notifications marked read through the latest indexed ledger');
  }else{
   await expect(mark).toBeDisabled();
   checks.push('Previously read real notifications retained a disabled mark-read action');
  }
  await page.getByRole('link',{name:'View query →'}).first().click();
  await expect(page).toHaveURL(/\/jobs\/\d+$/);
  checks.push('Notification opens its actual Testnet job');

  await restore();
  await page.goto(`${origin}/settings`,{waitUntil:'networkidle'});
  for(const width of [390,1440]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
  await page.route('**/api/v1/auth/logout',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'TEST_ONLY_OUTAGE',message:'Test-only outage'}})}));
  await page.getByRole('button',{name:'Disconnect wallet'}).click();
  await expect(page.getByText('Sign-out could not reach the API. Your session remains active; try again.')).toBeVisible();
  await expect(page.getByRole('button',{name:'Disconnect wallet'})).toBeVisible();
  assert.equal((await page.request.get(`${origin}/api/v1/auth/session`)).status(),200);
  checks.push('Isolated logout outage keeps the live session visible and offers retry');
  await page.unroute('**/api/v1/auth/logout');
  const logoutResponsePromise=page.waitForResponse(response=>response.url().includes('/v1/auth/logout')&&response.request().method()==='POST');
  await page.getByRole('button',{name:'Disconnect wallet'}).click();
  const logoutResponse=await logoutResponsePromise;
  assert.equal(logoutResponse.status(),200,'hosted API session revocation');
  await expect(page.getByRole('button',{name:'Connect wallet'}).first()).toBeVisible();
  const session=await page.request.get(`${origin}/api/v1/auth/session`);assert.equal(session.status(),401);
  checks.push('Disconnect removes browser wallet state and invalidates hosted API session');
  assert.deepEqual(errors,[]);assert(walletRequests.includes('SUBMIT_BLOB'));
  const evidence={observedAtUtc:new Date().toISOString(),origin,network:'Stellar Testnet',walletBridge:'ISOLATED_NODE_SIGNER_NOT_INSTALLED_FREIGHTER',walletRequestTypes:[...new Set(walletRequests)],checks,profileRestored:restored,notificationCount:before.data.length,notificationLatestLedger:maxLedger,pageErrors:errors,passed:true};
  await writeFile('docs/evidence/ui/account-workspace-live-2026-12-17.json',JSON.stringify(evidence,null,2)+'\n');
  console.log(JSON.stringify(evidence));
 }finally{if(authenticated&&!restored)await restore();}
}finally{await browser.close();}
