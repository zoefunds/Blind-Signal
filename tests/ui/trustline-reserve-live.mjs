import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {horizon,identity} from '../../scripts/testnet-lib.mjs';

const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const api=process.env.API_ORIGIN??'https://blind-signal-api.vercel.app';
const address=identity('reserve-check').publicKey();
const evidencePath='docs/evidence/ui/trustline-reserve-2026-12-17.json';
const prior=existsSync(evidencePath)?JSON.parse(readFileSync(evidencePath,'utf8')):null;
let fundingHash=prior?.address===address?prior.friendbotFundingHash??null:null;
try{await horizon.loadAccount(address);}catch(error){
 if(error.response?.status!==404)throw error;
 const response=await fetch(`https://friendbot.stellar.org/?addr=${address}`,{signal:AbortSignal.timeout(30000)});
 assert.equal(response.status,200,'single Friendbot request for dedicated reserve-check account');
 const funded=await response.json();
 fundingHash=funded.hash??null;
}
const account=await horizon.loadAccount(address);
assert.equal(account.balances.some(balance=>balance.asset_code==='USDC'),false);
if(!fundingHash){
 const first=await horizon.transactions().forAccount(address).order('asc').limit(1).call();
 fundingHash=first.records[0]?.hash??null;
}
assert.match(fundingHash,/^[a-f0-9]{64}$/);
const funding=await horizon.transactions().transaction(fundingHash).call();
assert.equal(funding.successful,true);
const statusResponse=await fetch(`${api}/v1/wallets/${address}/status`,{signal:AbortSignal.timeout(20000)});
assert.equal(statusResponse.status,200);
const status=await statusResponse.json();
assert.equal(status.exists,true);
assert.equal(status.hasTrustline,false);
assert(status.reserve?.canCreateTrustline);
const ledger=await horizon.ledgers().ledger(status.reserve.asOfLedger).call();
assert.equal(String(ledger.base_reserve_in_stroops),status.reserve.baseReserveStroops);
assert.equal(status.reserve.requiredStroops,String(BigInt(ledger.base_reserve_in_stroops)+BigInt(status.reserve.feeStroops)));
const browser=await chromium.launch({headless:true});
const pageErrors=[],requests=[];
try{
 const context=await browser.newContext({viewport:{width:390,height:844}});
 await context.addInitScript(address=>{
  window.freighter=true;
  window.addEventListener('message',event=>{
   const request=event.data;
   if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
   const response=request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY'?{publicKey:address}:request.type==='REQUEST_NETWORK_DETAILS'?{networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:'Test SDF Network ; September 2015'}}:{isConnected:true};
   window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin);
  });
 },address);
 const page=await context.newPage();
 page.on('pageerror',error=>pageErrors.push(error.message));
 page.on('request',request=>{if(request.url().includes('horizon-testnet.stellar.org/transactions')&&request.method()==='POST')requests.push(request.url());});
 await page.goto(`${origin}/onboarding`,{waitUntil:'networkidle',timeout:90000});
 await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
 await expect(page.getByText(/Spendable XLM:/)).toBeVisible();
 await expect(page.getByText(/configured fee budget/)).toBeVisible();
 await expect(page.getByRole('button',{name:'Review & sign trustline'})).toBeEnabled();
 await expect(page.getByRole('link',{name:/Open Circle faucet/})).toHaveAttribute('href','https://faucet.circle.com/');
 await expect(page.getByText(/Select USDC and Stellar Testnet/)).toBeVisible();
 await expect(page.getByText('Trustline not established')).toBeVisible();
 await expect(page.locator('.toast')).toBeEmpty({timeout:10000});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 const accessibility=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
 const accessibilityViolations=accessibility.violations.map(violation=>violation.id);
 assert.deepEqual(accessibilityViolations,[]);
 await page.screenshot({path:'docs/evidence/ui/trustline-reserve-390.png',fullPage:true,animations:'disabled'});

 await page.route(`**/api/v1/wallets/${address}/status`,async route=>{
  const response=await route.fetch();
  const body=await response.json();
  body.reserve={...body.reserve,spendableStroops:'0',shortfallStroops:body.reserve.requiredStroops,canCreateTrustline:false};
  await route.fulfill({response,body:JSON.stringify(body)});
 });
 await page.reload({waitUntil:'networkidle'});
 await expect(page.getByRole('button',{name:'Review & sign trustline'})).toBeDisabled();
 await expect(page.getByText(/Add at least .* XLM, then refresh this balance/)).toBeVisible();
 assert.deepEqual(requests,[]);
 assert.deepEqual(pageErrors,[]);
 const evidence={observedAtUtc:new Date().toISOString(),origin,api,network:'Stellar Testnet',address,friendbotFundingHash:fundingHash,actualHorizonLedger:ledger.sequence,actualBaseReserveStroops:String(ledger.base_reserve_in_stroops),reserve:status.reserve,officialFaucetUrl:'https://faucet.circle.com/',faucetSubmission:'NOT_PERFORMED',actualStatusScreenshot:'docs/evidence/ui/trustline-reserve-390.png',mobileOverflow:false,mobileAccessibilityViolations:accessibilityViolations,isolatedInsufficientReserveFixture:true,transactionPosts:0,pageErrors,passed:true};
 await writeFile(evidencePath,JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
 await context.close();
}finally{await browser.close();}
