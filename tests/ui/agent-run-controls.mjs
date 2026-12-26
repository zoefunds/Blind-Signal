import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {identity} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

// Local production web/API against a real expired Testnet vault. The owner can
// authenticate and inspect controls, but the API must reject a new run.
const origin=process.env.WEB_ORIGIN??'http://localhost:3000',owner=identity('buyer');
const browser=await chromium.launch({headless:true});
let messageSignatures=0,transactionSignatures=0;
try{
 const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage();
 const pageErrors=[];page.on('pageerror',error=>pageErrors.push(String(error)));
 await page.exposeBinding('__agentRunWallet',async(_source,request)=>{
  if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
  if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:owner.publicKey()};
  if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
  if(request.type==='SUBMIT_BLOB'){
   messageSignatures++;
   const hash=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(request.blob)])).digest();
   return {signedBlob:Buffer.from(owner.sign(hash)).toString('base64'),signerAddress:owner.publicKey()};
  }
  if(request.type==='SUBMIT_TRANSACTION')transactionSignatures++;
  throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
 });
 await context.addInitScript(()=>{
  window.freighter=true;
  window.addEventListener('message',event=>{
   const request=event.data;if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
   Promise.resolve(window.__agentRunWallet(request))
    .then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin))
    .catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));
  });
 });
 await page.goto(origin+'/agents/14',{waitUntil:'networkidle'});
 await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
 await page.locator('section').filter({hasText:'Agent execution'}).getByRole('button',{name:'Sign in with wallet'}).click();
 await expect(page.getByText('pnpm agent:listen --vault 14')).toBeVisible();
 await expect(page.getByRole('button',{name:'Queue agent run'})).toBeDisabled();
 await expect(page.getByText('No agent runs have been requested for this vault.')).toBeVisible();
 assert.equal(messageSignatures,1);assert.equal(transactionSignatures,0);
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
 const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
 assert.equal(overflow,false);assert.deepEqual(axe.violations.map(v=>v.id),[]);assert.deepEqual(pageErrors,[]);
 console.log(JSON.stringify({origin,mode:'isolated browser signer and real expired Testnet vault',messageSignatures,transactionSignatures,expiredOwnerQueueDisabled:true,overflow,automatedWcagViolations:0,pageErrors,passed:true}));
 await context.close();
}finally{await browser.close();}
