import assert from 'node:assert/strict';
import {Account,Asset,Keypair,Operation,TransactionBuilder} from '@stellar/stellar-sdk';
import {chromium,expect} from '@playwright/test';
import manifest from '../../deployments/testnet.json' with {type:'json'};

// Isolated browser fixture: inspect the recovery control without a live signature or broadcast.
const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const signer=Keypair.random();
const address=signer.publicKey();
const tx=new TransactionBuilder(new Account(address,'1'),{fee:'1000',networkPassphrase:manifest.networkPassphrase})
  .addOperation(Operation.changeTrust({asset:new Asset('USDC',manifest.asset.issuer)}))
  .setTimeout(120).build();
tx.sign(signer);
const hash=Buffer.from(tx.hash()).toString('hex');
const signedXdr=tx.toXDR();
const browser=await chromium.launch({headless:true});
const checks=[];
try{
  const context=await browser.newContext();
  await context.addInitScript(({address,hash,signedXdr})=>{
    sessionStorage.setItem('bs-wallet',address);
    localStorage.setItem(`bs-trustline:${address}`,JSON.stringify({hash,signedXdr}));
    window.freighter=true;
    window.__walletHarness={requests:[]};
    window.addEventListener('message',event=>{
      const request=event.data;
      if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
      window.__walletHarness.requests.push(request.type);
      let response={};
      if(request.type==='REQUEST_PUBLIC_KEY')response={publicKey:address};
      else if(request.type==='REQUEST_NETWORK_DETAILS')response={networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:'Test SDF Network ; September 2015'}};
      window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin);
    });
  },{address,hash,signedXdr});
  const page=await context.newPage();
  const pageErrors=[];
  page.on('pageerror',error=>pageErrors.push(String(error)));
  await page.route(`**/api/v1/wallets/${address}/status`,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({address,exists:true,hasTrustline:false,usdcBalance:'0.0000000',balances:[{asset_type:'native',balance:'10.0000000'}],reserve:{asOfLedger:1,baseReserveStroops:'5000000',feeStroops:'1000',spendableStroops:'90000000',requiredStroops:'5001000',shortfallStroops:'0',canCreateTrustline:true}})}));
  let lookups=0,posts=0,accountReads=0,sentXdr='',postStatus=503,accountSequence='1';
  await page.route(`**/transactions/${hash}`,route=>{lookups++;return route.fulfill({status:404,contentType:'application/json',body:'{"title":"Resource Missing"}'});});
  await page.route(`**/accounts/${address}`,route=>{
    accountReads++;
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({account_id:address,sequence:accountSequence,balances:[{asset_type:'native',balance:'10.0000000'}]})});
  });
  await page.route('**/transactions',route=>{
    posts++;
    sentXdr=new URLSearchParams(route.request().postData()??'').get('tx')??'';
    return route.fulfill({status:postStatus,contentType:'application/json',body:postStatus===503?'{"title":"Temporarily unavailable"}':'{"title":"Transaction Failed","extras":{"result_codes":{"transaction":"tx_bad_seq"}}}'});
  });
  await page.goto(`${origin}/onboarding`,{waitUntil:'networkidle'});
  await expect(page.getByRole('button',{name:'Reconcile transaction'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Review & sign trustline'})).toHaveCount(0);
  await page.getByRole('button',{name:'Reconcile transaction'}).click();
  await expect.poll(()=>lookups,{timeout:10000}).toBe(1);
  await expect(page.getByRole('button',{name:'Resubmit identical signed transaction'})).toBeVisible();
  assert.equal(lookups,1);
  checks.push('Unknown prior hash remains saved and offers explicit same-envelope recovery');
  await page.getByRole('button',{name:'Resubmit identical signed transaction'}).click();
  await expect.poll(()=>posts).toBe(1);
  assert.equal(sentXdr,signedXdr);
  assert.equal(lookups,2,'resubmission must recheck hash first');
  await expect(page.locator('#main-content [role="alert"]')).toContainText('503');
  assert.equal(await page.evaluate(address=>JSON.parse(localStorage.getItem(`bs-trustline:${address}`)).hash,address),hash);
  checks.push('Recovery sent only the identical signed XDR to an intercepted endpoint; failed send retained the hash');
  postStatus=400;
  await page.getByRole('button',{name:'Reconcile transaction'}).click();
  await expect(page.getByRole('button',{name:'Resubmit identical signed transaction'})).toBeVisible();
  await page.getByRole('button',{name:'Resubmit identical signed transaction'}).click();
  await expect(page.locator('#main-content [role="alert"]')).toContainText('sequence gap');
  assert.equal(await page.evaluate(address=>JSON.parse(localStorage.getItem(`bs-trustline:${address}`)).hash,address),hash);
  assert.equal(accountReads,1);
  checks.push('Definitive bad sequence with an unspent account sequence keeps the original intent locked');
  accountSequence='2';
  await page.getByRole('button',{name:'Reconcile transaction'}).click();
  await expect(page.getByRole('button',{name:'Resubmit identical signed transaction'})).toBeVisible();
  await page.getByRole('button',{name:'Resubmit identical signed transaction'}).click();
  await expect(page.getByRole('button',{name:'Review & sign trustline'})).toBeVisible();
  assert.equal(posts,3);
  assert.equal(lookups,8,'each recovery attempt requires a fresh hash check and bad-sequence reconciliation rechecks the hash');
  assert.equal(accountReads,2,'bad-sequence recovery must read the authoritative account sequence');
  assert.equal(await page.evaluate(address=>localStorage.getItem(`bs-trustline:${address}`),address),null);
  const requests=await page.evaluate(()=>window.__walletHarness.requests);
  assert(!requests.includes('SUBMIT_TRANSACTION'),'recovery must not request a new signature');
  assert.deepEqual(pageErrors,[]);
  checks.push('Definitive bad sequence plus missing hash and consumed account sequence releases the stale intent');
  await context.close();
  console.log(JSON.stringify({origin,mode:'isolated browser fixture; Horizon POST intercepted before network',checks,lookups,accountReads,interceptedPosts:posts,pageErrors,passed:true},null,2));
}finally{await browser.close();}
