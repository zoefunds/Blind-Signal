import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {identity} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const provider=identity('provider-browser');
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:390,height:844}});
const page=await context.newPage();
const requests=[];
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
try{
  await page.exposeBinding('__blindSignalReadOnlyWallet',async(_source,request)=>{
    requests.push(request.type);
    if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:provider.publicKey()};
    if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
    if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
    if(request.type==='SUBMIT_BLOB'){
      assert.equal(request.accountToSign,provider.publicKey());
      assert.equal(request.networkPassphrase,manifest.networkPassphrase);
      const digest=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(request.blob)])).digest();
      return {signedBlob:Buffer.from(provider.sign(digest)).toString('base64'),signerAddress:provider.publicKey()};
    }
    throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
  });
  await context.addInitScript(()=>{
    window.freighter=true;
    window.addEventListener('message',event=>{
      const request=event.data;
      if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
      Promise.resolve(window.__blindSignalReadOnlyWallet(request)).then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin)).catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));
    });
  });
  const statsResponse=await page.request.get(`${origin}/api/v1/providers/${provider.publicKey()}/stats`);
  assert.equal(statsResponse.status(),200);
  const stats=(await statsResponse.json()).data;
  const jobsResponse=await page.request.get(`${origin}/api/v1/jobs?provider=${provider.publicKey()}&limit=100`);
  assert.equal(jobsResponse.status(),200);
  const jobs=(await jobsResponse.json()).data;
  const settled=jobs.filter(job=>job.status===2);
  assert.equal(stats.settled_jobs,String(settled.length));
  assert.equal(stats.gross_settled_atomic,String(settled.reduce((n,job)=>n+BigInt(job.terms.price),0n)));
  assert.equal(stats.net_earned_atomic,String(settled.reduce((n,job)=>n+BigInt(job.terms.payout),0n)));
  const demoService=await (await page.request.get(`${origin}/api/v1/services/1`)).json();
  const demoProvider=demoService.data.provider;
  const demoStats=await (await page.request.get(`${origin}/api/v1/providers/${demoProvider}/stats`)).json();
  const demoJobs=await (await page.request.get(`${origin}/api/v1/jobs?provider=${demoProvider}&limit=100`)).json();
  const demoSettled=demoJobs.data.filter(job=>job.status===2);
  assert.equal(demoStats.data.settled_jobs,String(demoSettled.length));
  assert.equal(demoStats.data.gross_settled_atomic,String(demoSettled.reduce((n,job)=>n+BigInt(job.terms.price),0n)));
  assert.equal(demoStats.data.net_earned_atomic,String(demoSettled.reduce((n,job)=>n+BigInt(job.terms.payout),0n)));
  const money=atomic=>`${BigInt(atomic)/10000000n}.${(BigInt(atomic)%10000000n).toString().padStart(7,'0').replace(/0+$/,'')||'00'}`;
  await page.goto(`${origin}/provider/earnings`,{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForLoadState('networkidle',{timeout:30000}).catch(()=>{});
  await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
  await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).click();
  await expect(page.locator('.stat').filter({hasText:'Gross settled'}).locator('strong')).toHaveText(money(stats.gross_settled_atomic),{timeout:30000});
  await expect(page.locator('.stat').filter({hasText:'Net earned'}).locator('strong')).toHaveText(money(stats.net_earned_atomic));
  await expect(page.locator('.stat').filter({hasText:'Active services'}).locator('strong')).toHaveText(stats.active_services);
  await expect(page.locator('.stat').filter({hasText:'Pending queries'}).locator('strong')).toHaveText(stats.pending_jobs);
  await expect(page.locator('.chart-col')).toHaveCount(stats.payoutDays.length);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const accessibility=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  assert.deepEqual(accessibility.violations.map(item=>item.id),[]);
  assert.deepEqual(errors,[]);
  assert(!requests.includes('SUBMIT_TRANSACTION'));
  const evidence={observedAtUtc:new Date().toISOString(),network:'Stellar Testnet',origin,provider:provider.publicKey(),settledJobs:stats.settled_jobs,grossSettledAtomic:stats.gross_settled_atomic,netEarnedAtomic:stats.net_earned_atomic,activeServices:stats.active_services,pendingJobs:stats.pending_jobs,chartDays:stats.payoutDays,publicDemoProvider:{address:demoProvider,settledJobs:demoStats.data.settled_jobs,grossSettledAtomic:demoStats.data.gross_settled_atomic,netEarnedAtomic:demoStats.data.net_earned_atomic,independentJobSumMatches:true},independentCurrentJobSumMatches:true,hostedProviderStudioMatchesApi:true,mobileOverflow:false,wcagAutomatedViolations:0,pageErrors:errors,walletBridge:'ISOLATED_NODE_MESSAGE_SIGNER_NO_TRANSACTION',transactionSigningRequests:0,passed:true};
  await writeFile('docs/evidence/ui/provider-analytics-2026-12-17.json',JSON.stringify(evidence,null,2)+'\n');
  console.log(JSON.stringify(evidence));
}finally{await browser.close();}
