import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {identity} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

// Hosted owner request against a real, active, zero-USDC Testnet vault.
// This queues an actual local-agent run without authorizing a purchase.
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
 await page.goto(origin+'/agents/11',{waitUntil:'networkidle'});
 await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
 await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).click();
 await expect(page.getByText('pnpm agent:listen --vault 11')).toBeVisible();
 await expect(page.getByRole('button',{name:'Queue agent run'})).toBeEnabled();
 let created=false;
 if(await page.getByText('No agent runs have been requested for this vault.').isVisible()){
  await page.getByRole('button',{name:'Queue agent run'}).click();created=true;
 }
 await expect(page.getByText('Run failed')).toBeVisible();
 await expect(page.getByText('policy validated')).toBeVisible();
 const runText=await page.getByText(/inventory · Run [0-9a-f-]{36}/).textContent();
 const runId=runText?.match(/[0-9a-f-]{36}/)?.[0];assert.ok(runId);
 assert.equal(messageSignatures,1);assert.equal(transactionSignatures,0);
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
 const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
 if(overflow)console.log(JSON.stringify({overflowElements:await page.evaluate(()=>[...document.querySelectorAll('*')].filter(element=>element.getBoundingClientRect().right>innerWidth+1).map(element=>({tag:element.tagName,text:element.textContent?.slice(0,100),right:element.getBoundingClientRect().right})).slice(0,12))}));
 if(axe.violations.length)console.log(JSON.stringify({axeViolations:axe.violations.map(violation=>({id:violation.id,nodes:violation.nodes.map(node=>({target:node.target,html:node.html,summary:node.failureSummary})).slice(0,5)}))}));
 assert.equal(overflow,false);assert.deepEqual(axe.violations.map(v=>v.id),[]);assert.deepEqual(pageErrors,[]);
 console.log(JSON.stringify({origin,mode:'isolated owner message signer and real zero-USDC Testnet vault',vaultId:'11',runId,messageSignatures,transactionSignatures,created,queuedAndClaimed:true,reportedState:'FAILED',publicTrace:['POLICY_VALIDATED'],overflow,automatedWcagViolations:0,pageErrors,passed:true}));
 await context.close();
}finally{await browser.close();}
