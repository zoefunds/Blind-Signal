import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {identity} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const owner=identity('buyer');
const prior=JSON.parse(readFileSync('docs/evidence/ui/ui-agent-policy-2026-12-18.json','utf8'));
const origin='https://blind-signal.vercel.app';
const browser=await chromium.launch({headless:true});
const walletRequests=[],pageErrors=[];
try{
 const context=await browser.newContext({viewport:{width:390,height:844}});
 const page=await context.newPage();page.on('pageerror',error=>pageErrors.push(error.message));
 await page.exposeBinding('__policyWallet',async(_source,request)=>{
  walletRequests.push(request.type);
  if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:owner.publicKey()};
  if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
  if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
  if(request.type==='SUBMIT_BLOB'){
   assert.equal(request.accountToSign,owner.publicKey());
   const digest=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(request.blob)])).digest();
   return {signedBlob:Buffer.from(owner.sign(digest)).toString('base64'),signerAddress:owner.publicKey()};
  }
  throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
 });
 await context.addInitScript(()=>{window.freighter=true;window.addEventListener('message',event=>{const request=event.data;if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;Promise.resolve(window.__policyWallet(request)).then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin)).catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));});});
 await page.goto(`${origin}/agents/${prior.vaultId}`,{waitUntil:'networkidle',timeout:90000});
 await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
 await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).first().click();
 const panel=page.locator('section').filter({has:page.getByRole('heading',{name:'Test a denied purchase'})});
 await expect(panel.getByRole('button',{name:'Simulate denied purchase'})).toBeEnabled({timeout:30000});
 await panel.getByRole('combobox',{name:'Service outside allowlist'}).selectOption('2');
 const responsePromise=page.waitForResponse(response=>response.url().includes(`/v1/vaults/${prior.vaultId}/policy-probe`),{timeout:90000});
 await panel.getByRole('button',{name:'Simulate denied purchase'}).click();
 const response=await responsePromise;assert.equal(response.status(),200,await response.text());
 const result=await response.json();assert.equal(result.contractErrorCode,16);assert.equal(result.unchanged,true);assert.equal(result.submitted,false);assert.equal(result.transactionHash,null);
 await expect(panel.getByText('Contract rejected: ServiceDenied #16')).toBeVisible();
 await expect(panel.getByText('No transaction was submitted.',{exact:false})).toBeVisible();
 assert.equal(walletRequests.filter(type=>type==='SUBMIT_TRANSACTION').length,0);
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
 if(overflow){const offenders=await page.evaluate(()=>[...document.querySelectorAll('*')].filter(element=>element.getBoundingClientRect().right>innerWidth+1).slice(0,8).map(element=>({tag:element.tagName,className:element.className,text:element.textContent?.slice(0,80),right:element.getBoundingClientRect().right})));throw new Error(`MOBILE_OVERFLOW:${JSON.stringify(offenders)}`);}
 assert.deepEqual(pageErrors,[]);
 const accessibility=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
 assert.deepEqual(accessibility.violations.map(violation=>({id:violation.id,nodes:violation.nodes.map(node=>({target:node.target,summary:node.failureSummary}))})),[]);
 await expect(page.getByText('Wallet ownership verified')).toBeHidden({timeout:10000});
 await panel.evaluate(element=>window.scrollTo({top:element.getBoundingClientRect().top+window.scrollY-90,behavior:'instant'}));
 await page.screenshot({path:'docs/evidence/ui/agent-policy-probe-390-2026-12-18.png'});
 const evidence={...prior,hostedCheckedAtUtc:new Date().toISOString(),hostedApiStatus:response.status(),hostedLedger:result.asOfLedger,hostedContractError:result.contractError,hostedUnchanged:result.unchanged,hostedSubmitted:result.submitted,hostedTransactionHash:result.transactionHash,isolatedBrowserMessageSignatures:walletRequests.filter(type=>type==='SUBMIT_BLOB').length,browserTransactionSignatures:0,mobileOverflow:overflow,automatedA11yViolations:0,pageErrors,screenshot:'docs/evidence/ui/agent-policy-probe-390-2026-12-18.png',walletBridge:'ISOLATED_NODE_MESSAGE_SIGNER_NOT_INSTALLED_VARIAL'};
 writeFileSync('docs/evidence/ui/ui-agent-policy-2026-12-18.json',JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
 await context.close();
}finally{await browser.close();}
