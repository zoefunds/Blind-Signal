import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {identity,json} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const vault=JSON.parse(readFileSync('docs/evidence/rotated-agent-vault-2026-12-20.json','utf8'));
const statePath='private/rotated-agent-browser-run-2026-12-20.json';
const evidencePath='docs/evidence/ui/rotated-agent-run-queue-2026-12-20.json';
const owner=identity('buyer');assert.equal(vault.owner,owner.publicKey());
let messageSignatures=0,transactionSignatures=0;
const browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage();
 const pageErrors=[];page.on('pageerror',error=>pageErrors.push(String(error)));
 await page.exposeBinding('__rotatedAgentWallet',async(_source,request)=>{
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
   Promise.resolve(window.__rotatedAgentWallet(request))
    .then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin))
    .catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));
  });
 });
 const response=await page.goto(`${origin}/agents/${vault.vaultId}`,{waitUntil:'networkidle'});
 assert.equal(response?.status(),200);
 await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
 await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).first().click();
 await expect(page.getByText(`pnpm agent:listen --vault ${vault.vaultId}`)).toBeVisible();
 const cards=page.locator('[aria-label="Agent run history"] > .agent-run-card');
 const hadSavedRun=existsSync(statePath);
 if(!hadSavedRun){
  const before=await cards.count();
  if(before===0){
   await expect(page.getByRole('button',{name:'Queue agent run'})).toBeEnabled();
   await page.getByRole('button',{name:'Queue agent run'}).click();
   await expect(cards).toHaveCount(1,{timeout:20000});
  }else assert.equal(before,1,'Existing run requires manual reconciliation before another queue');
 }
 await expect(cards.first()).toBeVisible();
 const text=await cards.first().textContent();
 const runId=text?.match(/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/)?.[0];
 assert(runId,'Run ID missing after queue/reconciliation');
 if(hadSavedRun)assert.equal(JSON.parse(readFileSync(statePath,'utf8')).runId,runId);
 else writeFileSync(statePath,JSON.stringify({vaultId:vault.vaultId,runId,owner:owner.publicKey()}),{mode:0o600,flag:'wx'});
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
 const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
 assert.equal(overflow,false);assert.deepEqual(axe.violations.map(item=>item.id),[]);
 assert.deepEqual(pageErrors,[]);assert.equal(transactionSignatures,0);
 const evidence={origin,network:'Stellar Testnet',vaultId:vault.vaultId,runId,mode:'ISOLATED_OWNER_MESSAGE_SIGNER_REAL_HOSTED_QUEUE',messageSignatures,transactionSignatures,hadSavedRun,overflow,automatedWcagViolations:0,pageErrors,passed:true};
 if(existsSync(evidencePath)){
  const earlier=JSON.parse(readFileSync(evidencePath,'utf8'));
  assert.equal(earlier.vaultId,vault.vaultId);assert.equal(earlier.runId,runId);
  console.log(JSON.stringify({...evidence,replayNoNewQueue:true}));
 }else{json(evidencePath,evidence);console.log(JSON.stringify(evidence));}
 await context.close();
}finally{await browser.close();}
