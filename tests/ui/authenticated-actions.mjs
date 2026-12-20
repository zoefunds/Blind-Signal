import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium,expect} from '@playwright/test';
import {identity,json} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

// Exercises hosted controls with real API reads. Only authentication messages
// can be signed by this isolated bridge; a transaction request fails the test.
const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const browser=await chromium.launch({headless:true});
const report={origin,network:'Stellar Testnet',mode:'ISOLATED_MESSAGE_SIGNERS_NO_TRANSACTION_SIGNING',roles:[],passed:false};
try{
 for(const role of ['buyer','provider']){
  const key=identity(role);
  let messages=0,transactions=0;
  const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
  await context.exposeBinding('__actionWallet',async(_source,request)=>{
   if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
   if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:key.publicKey()};
   if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
   if(request.type==='SUBMIT_BLOB'){
    messages++;
    const digest=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(request.blob)])).digest();
    return {signedBlob:Buffer.from(key.sign(digest)).toString('base64'),signerAddress:key.publicKey()};
   }
   if(request.type==='SUBMIT_TRANSACTION')transactions++;
   throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
  });
  await context.addInitScript(()=>{
   window.freighter=true;
   window.addEventListener('message',event=>{
    const request=event.data;
    if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
    Promise.resolve(window.__actionWallet(request))
     .then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin))
     .catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));
   });
  });
  const page=await context.newPage(),errors=[],checks=[];
  page.on('pageerror',error=>errors.push(String(error)));
  await page.goto(origin+'/profile',{waitUntil:'networkidle'});
  await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
  await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).first().click();
  await expect(page.locator('#main-content').getByText('Wallet ownership verified')).toBeVisible();
  if(role==='buyer'){
   await page.goto(origin+'/jobs',{waitUntil:'networkidle'});
   for(const [button,query] of [['My purchases','buyer'],['Agent-signed','agent'],['Provider jobs','provider']]){
    const response=page.waitForResponse(item=>item.url().includes('/api/v1/jobs?')&&new URL(item.url()).searchParams.has(query));
    await page.getByRole('button',{name:button}).click();
    assert.equal((await response).status(),200,button);
    await expect(page.getByRole('button',{name:button})).toHaveClass(/active/);
    checks.push(`${button} fetched role-filtered Testnet jobs`);
   }
   await page.getByRole('button',{name:'All public queries'}).click();
   await expect(page.getByRole('button',{name:'All public queries'})).toHaveClass(/active/);
   checks.push('All public queries reset the role filter');
   await page.goto(origin+'/receipts/62',{waitUntil:'networkidle'});
   await page.getByRole('button',{name:'Independently verify public proof'}).click();
   await expect(page.getByText(/Proof verified|Public proof verified|Verification passed/i).first()).toBeVisible({timeout:30000});
   checks.push('Receipt #62 proof verified in browser');
   await page.goto(origin+'/marketplace/1',{waitUntil:'networkidle'});
   await page.getByRole('button',{name:'1,000 units'}).click();
   await expect(page.getByRole('button',{name:'1,000 units'})).toHaveAttribute('aria-pressed','true');
   checks.push('Published threshold selection updated');
  }else{
   await page.goto(origin+'/provider/earnings',{waitUntil:'networkidle'});
   const period=page.getByLabel('Creation period');
   const periodResponse=page.waitForResponse(item=>item.url().includes('/api/v1/providers/')&&item.url().includes('/earnings?')&&new URL(item.url()).searchParams.get('window')==='7d');
   await period.selectOption('7d');
   assert.equal((await periodResponse).status(),200);
   await expect(period).toHaveValue('7d');
   checks.push('Seven-day provider earnings fetched from hosted API');
   const service=page.getByLabel('Service',{exact:true});
   const option=service.locator('option').nth(1);
   const serviceId=await option.getAttribute('value');
   assert(serviceId,'provider has a published service');
   const serviceResponse=page.waitForResponse(item=>item.url().includes('/api/v1/providers/')&&item.url().includes('/earnings?')&&new URL(item.url()).searchParams.get('serviceId')===serviceId);
   await service.selectOption(serviceId);
   assert.equal((await serviceResponse).status(),200);
   await expect(service).toHaveValue(serviceId);
   checks.push(`Service #${serviceId} earnings filter fetched from hosted API`);
   await page.goto(origin+'/provider/services/new',{waitUntil:'networkidle'});
   await page.getByRole('button',{name:'Continue'}).click();
   assert.equal(new URL(page.url()).pathname,'/provider/services/new');
   checks.push('Incomplete service form did not advance or publish');
  }
  assert.equal(transactions,0);
  assert.deepEqual(errors,[]);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  report.roles.push({role,address:key.publicKey(),checks,messageSignatures:messages,transactionSignatures:transactions,pageErrors:errors});
  await context.close();
 }
 report.passed=true;
 json('docs/evidence/ui/authenticated-actions-2026-12-20.json',report);
 console.log(JSON.stringify({origin,roles:report.roles.map(({role,checks,messageSignatures,transactionSignatures})=>({role,checks:checks.length,messageSignatures,transactionSignatures})),passed:true}));
}finally{await browser.close();}
