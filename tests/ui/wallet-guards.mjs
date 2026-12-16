import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';

// Isolated Freighter message harness. This verifies UI guards; it does not
// replace the installed-extension acceptance journey or broadcast a transaction.
const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const buyer='GA4B4MIYIDM3D5YYM2O3JHJGKLF32Y6BM7DHOOGRGWAJ4VYGB7QIFBZY';
const testnet='Test SDF Network ; September 2015';
const mainnet='Public Global Stellar Network ; September 2015';
const futurenet='Test SDF Future Network ; October 2022';
const browser=await chromium.launch({headless:true});
const checks=[];
try{
  async function pageWithWallet({rejectAccess=false,network=mainnet}={}){
    const context=await browser.newContext();
    await context.addInitScript(({address,reject,passphrase})=>{
      window.freighter=true;
      window.__walletHarness={requests:[],network:passphrase};
      window.addEventListener('message',event=>{
        const request=event.data;
        if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
        window.__walletHarness.requests.push(request.type);
        let response={};
        if(request.type==='REQUEST_ACCESS')response=reject?{apiError:{code:-1,message:'Wallet access declined'}}:{publicKey:address};
        else if(request.type==='REQUEST_PUBLIC_KEY')response={publicKey:address};
        else if(request.type==='REQUEST_NETWORK_DETAILS')response={networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:window.__walletHarness.network}};
        window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin);
      });
    },{address:buyer,reject:rejectAccess,passphrase:network});
    return {context,page:await context.newPage()};
  }

  {
    const {context,page}=await pageWithWallet({rejectAccess:true});
    await page.goto(origin+'/onboarding',{waitUntil:'networkidle'});
    await page.locator('#main-content').getByRole('button',{name:'Connect wallet',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Connect your wallet'})).toContainText('Wallet access declined');
    const requests=await page.evaluate(()=>window.__walletHarness.requests);
    assert(!requests.includes('SUBMIT_TRANSACTION')&&!requests.includes('SUBMIT_BLOB'));
    checks.push('Rejected wallet access leaves connection unapproved and sends no signing request');
    await context.close();
  }
  for(const [label,network] of [['Mainnet',mainnet],['Futurenet',futurenet]]){
    const {context,page}=await pageWithWallet({network});
    await page.goto(origin+'/onboarding',{waitUntil:'networkidle'});
    await page.locator('#main-content').getByRole('button',{name:'Connect wallet',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Connect your wallet'})).toContainText('Connected in read-only mode');
    await page.goto(origin+'/marketplace/1',{waitUntil:'networkidle'});
    await page.getByRole('button',{name:'1,000 units',exact:true}).click();
    await page.getByRole('button',{name:'Review & purchase'}).click();
    await expect(page.getByRole('dialog',{name:'Review & purchase'})).toContainText('Select Stellar Testnet');
    const requests=await page.evaluate(()=>window.__walletHarness.requests);
    assert(!requests.includes('SUBMIT_TRANSACTION')&&!requests.includes('SUBMIT_BLOB'));
    checks.push(`${label} wallet can inspect service but cannot prepare or sign a purchase`);
    await context.close();
  }
  {
    const {context,page}=await pageWithWallet({network:testnet});
    await page.goto(origin+'/settings',{waitUntil:'networkidle'});
    await page.locator('#main-content').getByRole('button',{name:'Connect wallet',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Connect your wallet'})).toBeHidden();
    await page.evaluate(passphrase=>{window.__walletHarness.network=passphrase;},mainnet);
    await page.getByRole('button',{name:'Sign in with wallet'}).click();
    await expect(page.locator('#main-content')).toContainText('Select Stellar Testnet');
    const requests=await page.evaluate(()=>window.__walletHarness.requests);
    assert(!requests.includes('SUBMIT_TRANSACTION')&&!requests.includes('SUBMIT_BLOB'));
    checks.push('Network switch after connection blocks message signing before challenge');
    await context.close();
  }
  console.log(JSON.stringify({origin,mode:'isolated Freighter message harness',checks,passed:checks.length===4},null,2));
}finally{await browser.close();}
