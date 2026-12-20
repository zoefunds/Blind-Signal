import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium,expect} from '@playwright/test';
import {identity,json} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

// Real hosted authenticated controls with isolated message-only signers. This
// never signs a transaction; it records what each actual role can operate.
const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const browser=await chromium.launch({headless:true});
const scenarios=[
 {role:'buyer',key:identity('buyer'),routes:['/agents/16','/agents/new','/jobs','/jobs/62','/receipts/62','/profile','/settings','/notifications','/marketplace/1','/onboarding']},
 {role:'provider',key:identity('provider'),routes:['/provider','/provider/inbox','/provider/earnings','/provider/services/new','/provider/services/1','/profile','/settings','/notifications']},
];
const results=[];
try{
 for(const scenario of scenarios){
  let messageSignatures=0,transactionSignatures=0;
  const context=await browser.newContext({viewport:{width:390,height:844}});
  await context.exposeBinding('__inventoryWallet',async(_source,request)=>{
   if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
   if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:scenario.key.publicKey()};
   if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
   if(request.type==='SUBMIT_BLOB'){
    messageSignatures++;
    const hash=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(request.blob)])).digest();
    return {signedBlob:Buffer.from(scenario.key.sign(hash)).toString('base64'),signerAddress:scenario.key.publicKey()};
   }
   if(request.type==='SUBMIT_TRANSACTION')transactionSignatures++;
   throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
  });
  await context.addInitScript(()=>{
   window.freighter=true;
   window.addEventListener('message',event=>{
    const request=event.data;if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
    Promise.resolve(window.__inventoryWallet(request))
     .then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin))
     .catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));
   });
  });
  const page=await context.newPage(),errors=[],authResponses=[];
  page.on('pageerror',error=>errors.push(String(error)));
  page.on('response',response=>{if(response.url().includes('/api/v1/auth/session'))authResponses.push(response.status());});
  await page.goto(origin+'/profile',{waitUntil:'networkidle'});
  await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
  await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).first().click();
  await expect(page.getByText('Wallet ownership verified')).toBeVisible();
  const routeResults=[];
  for(const route of scenario.routes){
   const response=await page.goto(origin+route,{waitUntil:'networkidle'});
   assert.equal(response?.status(),200,route);
   const controls=await page.evaluate(()=>({
    buttons:[...document.querySelectorAll('#main-content button')].filter(element=>element.getClientRects().length).map(element=>({label:element.getAttribute('aria-label')||element.textContent?.trim(),disabled:element.disabled})),
    links:[...document.querySelectorAll('#main-content a')].filter(element=>element.getClientRects().length).map(element=>({label:element.getAttribute('aria-label')||element.textContent?.trim(),href:element.getAttribute('href')})),
    overflow:document.documentElement.scrollWidth>innerWidth,
   }));
   assert.equal(controls.overflow,false,`${scenario.role} ${route} overflow`);
   assert(controls.buttons.every(button=>!!button.label),`${scenario.role} ${route} unlabeled button`);
   assert(controls.links.every(link=>!!link.label&&!!link.href&&link.href!=='#'),`${scenario.role} ${route} dead link`);
   if(controls.buttons.some(button=>button.label==='Sign in with wallet')){
    const storage=await page.evaluate(()=>({wallet:!!sessionStorage.getItem('bs-wallet'),csrf:!!sessionStorage.getItem('bs-csrf')}));
    console.error(JSON.stringify({role:scenario.role,route,authResponseStatuses:authResponses,storage,buttonLabels:controls.buttons.map(button=>button.label)}));
    assert.fail(`${scenario.role} ${route} lost verified session`);
   }
   routeResults.push({route,...controls});
  }
  assert.equal(transactionSignatures,0);
  assert.deepEqual(errors,[]);
  assert(authResponses.length>=scenario.routes.length);
  assert(authResponses.every(status=>status===200),`${scenario.role} session checks must stay valid across routes`);
  results.push({role:scenario.role,address:scenario.key.publicKey(),messageSignatures,transactionSignatures,authSessionStatusCodes:authResponses,routes:routeResults,pageErrors:errors});
  await context.close();
 }
 const report={origin,network:'Stellar Testnet',mode:'ISOLATED_MESSAGE_SIGNERS_REAL_HOSTED_AUTHENTICATED_VIEWS',roles:results,limitation:'Control inventory and accessibility shape only; financial controls require separate explicit action tests.',passed:true};
 json('docs/evidence/ui/authenticated-control-inventory-2026-12-20.json',report);
 console.log(JSON.stringify({origin,roles:results.map(result=>({role:result.role,routeCount:result.routes.length,buttonCount:result.routes.reduce((n,route)=>n+route.buttons.length,0),linkCount:result.routes.reduce((n,route)=>n+route.links.length,0),messageSignatures:result.messageSignatures,transactionSignatures:result.transactionSignatures})),passed:true}));
}finally{await browser.close();}
