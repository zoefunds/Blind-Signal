import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {identity,json} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const result=JSON.parse(readFileSync('docs/evidence/rotated-agent-run-2026-12-20.json','utf8'));
const owner=identity('buyer');assert.equal(result.owner,owner.publicKey());
const browser=await chromium.launch({headless:true});
let messageSignatures=0,transactionSignatures=0;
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
 const response=await page.goto(`${origin}/agents/${result.vaultId}`,{waitUntil:'networkidle'});assert.equal(response?.status(),200);
 await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
 await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).first().click();
 const card=page.locator('[aria-label="Agent run history"] > .agent-run-card').filter({hasText:result.runId});
 await expect(card).toContainText('Run completed',{timeout:30000});
 await expect(card).toContainText('answer confirmed');
 await expect(card.getByRole('link',{name:`job #${result.jobId}`}).first()).toHaveAttribute('href',`/jobs/${result.jobId}`);
 await expect(page.getByRole('button',{name:'Queue agent run'})).toBeDisabled();
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
 const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
 assert.equal(overflow,false);assert.deepEqual(axe.violations.map(item=>item.id),[]);
 await expect(page.locator('.toast')).toBeEmpty({timeout:10000});
 await card.screenshot({path:'docs/evidence/ui/rotated-agent-run-59-390-2026-12-20.png'});
 await card.getByRole('link',{name:`job #${result.jobId}`}).first().click();
 await expect(page.getByRole('heading',{name:`Query #${result.jobId}`})).toBeVisible();
 await expect(page.getByText('PROOF VERIFIED · SETTLEMENT CONFIRMED')).toBeVisible();
 await page.getByRole('link',{name:'Open public receipt'}).click();
 await expect(page.getByRole('heading',{name:`Receipt #${result.jobId}`})).toBeVisible();
 await page.getByRole('button',{name:'Independently verify public proof'}).click();
 await expect(page.getByText('Native BN254 verifier accepted the public proof (read-only RPC simulation)')).toBeVisible({timeout:30000});
 assert.deepEqual(pageErrors,[]);assert.equal(transactionSignatures,0);
 const evidence={origin,network:'Stellar Testnet',vaultId:result.vaultId,runId:result.runId,jobId:result.jobId,mode:'ISOLATED_OWNER_MESSAGE_SIGNER_READ_ONLY_COMPLETION',messageSignatures,transactionSignatures,runCompleted:true,receiptProofVerifiedInBrowser:true,overflow,automatedWcagViolations:0,pageErrors,screenshot:'docs/evidence/ui/rotated-agent-run-59-390-2026-12-20.png',passed:true};
 json('docs/evidence/ui/rotated-agent-run-complete-2026-12-20.json',evidence);console.log(JSON.stringify(evidence));
 await context.close();
}finally{await browser.close();}
