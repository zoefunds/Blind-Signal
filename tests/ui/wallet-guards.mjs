import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';

// Isolated Freighter message harness. This verifies UI guards; it does not
// replace the installed-extension acceptance journey or broadcast a transaction.
const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const live=process.env.WALLET_GUARDS_LIVE!=='0';
const buyer='GA4B4MIYIDM3D5YYM2O3JHJGKLF32Y6BM7DHOOGRGWAJ4VYGB7QIFBZY';
const zeroUsdcWallet=JSON.parse(readFileSync('docs/evidence/ui/live-onboarding-bridge.json','utf8')).address;
const provider=JSON.parse(readFileSync('fixtures/services.json','utf8')).find(service=>service.key==='inventory').provider;
const testnet='Test SDF Network ; September 2015';
const mainnet='Public Global Stellar Network ; September 2015';
const futurenet='Test SDF Future Network ; October 2022';
const browser=await chromium.launch({headless:true});
const checks=[];
try{
  async function pageWithWallet({rejectAccess=false,rejectTransaction=false,network=mainnet,address=buyer}={}){
    const context=await browser.newContext();
    await context.addInitScript(({address,reject,rejectSign,passphrase})=>{
      window.freighter=true;
      window.__walletHarness={requests:[],network:passphrase,address,flipAccountOnNextNetworkCheck:null};
      window.addEventListener('message',event=>{
        const request=event.data;
        if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
        window.__walletHarness.requests.push(request.type);
        let response={};
        if(request.type==='REQUEST_ACCESS')response=reject?{apiError:{code:-1,message:'Wallet access declined'}}:{publicKey:window.__walletHarness.address};
        else if(request.type==='REQUEST_PUBLIC_KEY')response={publicKey:window.__walletHarness.address};
        else if(request.type==='REQUEST_NETWORK_DETAILS'){
          if(window.__walletHarness.flipAccountOnNextNetworkCheck){
            window.__walletHarness.address=window.__walletHarness.flipAccountOnNextNetworkCheck;
            window.__walletHarness.flipAccountOnNextNetworkCheck=null;
          }
          response={networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:window.__walletHarness.network}};
        }
        else if(request.type==='SUBMIT_TRANSACTION'&&rejectSign)response={apiError:{code:-1,message:'Signature declined by user'}};
        window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin);
      });
    },{address,reject:rejectAccess,rejectSign:rejectTransaction,passphrase:network});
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
    await page.unrouteAll({behavior:'wait'});
    await context.close();
  }
  for(const [label,network] of [['Mainnet',mainnet],['Futurenet',futurenet]]){
    const {context,page}=await pageWithWallet({network});
    await page.route('**/api/v1/services/1',async route=>{
      const response=await route.fetch();
      const body=await response.json();
      body.data.snapshot.data.observed_at=String(Math.floor(Date.now()/1000));
      await route.fulfill({response,body:JSON.stringify(body)});
    });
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
    await page.unrouteAll({behavior:'wait'});
    await context.close();
  }
  if(live){
  {
    const response=await fetch(`https://blind-signal-api.vercel.app/v1/wallets/${zeroUsdcWallet}/status`);
    assert.equal(response.status,200);
    const actual=await response.json();
    assert(actual.exists&&actual.hasTrustline&&actual.usdcBalance==='0.0000000','low-balance check requires a real zero-USDC Testnet wallet');
    const {context,page}=await pageWithWallet({network:testnet,address:zeroUsdcWallet});
    await page.goto(origin+'/marketplace/1',{waitUntil:'networkidle'});
    await page.getByRole('button',{name:'Connect wallet',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Connect your wallet'})).toBeHidden();
    await page.getByRole('button',{name:'1,000 units',exact:true}).click();
    await page.getByRole('button',{name:'Review & purchase'}).click();
    await expect(page.getByRole('dialog',{name:'Review & purchase'})).toContainText('Insufficient official Testnet USDC',{timeout:45000});
    const requests=await page.evaluate(()=>window.__walletHarness.requests);
    assert(!requests.includes('SUBMIT_TRANSACTION')&&!requests.includes('SUBMIT_BLOB'));
    checks.push('Real zero-USDC Testnet wallet sees actionable balance error before signing');
    await page.unrouteAll({behavior:'wait'});
    await context.close();
  }
  {
    const response=await fetch(`https://blind-signal-api.vercel.app/v1/wallets/${buyer}/status`);
    assert.equal(response.status,200);
    const actual=await response.json();
    assert(actual.exists&&actual.hasTrustline&&Number(actual.usdcBalance)>=0.5,'funded-wallet review requires an actual Testnet balance');
    const {context,page}=await pageWithWallet({network:testnet});
    await page.goto(origin+'/marketplace/1',{waitUntil:'networkidle'});
    await page.getByRole('button',{name:'Connect wallet',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Connect your wallet'})).toBeHidden();
    await page.getByRole('button',{name:'1,000 units',exact:true}).click();
    await page.getByRole('button',{name:'Review & purchase'}).click();
    await expect(page.getByRole('dialog',{name:'Review & purchase'}).getByRole('button',{name:'Review in wallet & sign'})).toBeEnabled({timeout:45000});
    const requests=await page.evaluate(()=>window.__walletHarness.requests);
    assert(!requests.includes('SUBMIT_TRANSACTION')&&!requests.includes('SUBMIT_BLOB'));
    checks.push('Real funded Testnet wallet reaches review without automatic signing');
    await page.unrouteAll({behavior:'wait'});
    await context.close();
  }
  {
    const {context,page}=await pageWithWallet({network:testnet,rejectTransaction:true});
    await page.goto(origin+'/marketplace/1',{waitUntil:'networkidle'});
    await page.getByRole('button',{name:'Connect wallet',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Connect your wallet'})).toBeHidden();
    await page.getByRole('button',{name:'1,000 units',exact:true}).click();
    await page.getByRole('button',{name:'Review & purchase'}).click();
    const dialog=page.getByRole('dialog',{name:'Review & purchase'});
    await expect(dialog.getByRole('button',{name:'Review in wallet & sign'})).toBeEnabled({timeout:45000});
    await dialog.getByRole('button',{name:'Review in wallet & sign'}).click();
    await expect(dialog).toContainText('Signature declined by user');
    assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('bs-pending:')).length),0);
    const requests=await page.evaluate(()=>window.__walletHarness.requests);
    assert.equal(requests.filter(type=>type==='SUBMIT_TRANSACTION').length,1);
    checks.push('Declined Testnet signature leaves no saved transaction hash or broadcast');
    await page.unrouteAll({behavior:'wait'});
    await context.close();
  }
  {
    const {context,page}=await pageWithWallet({network:testnet});
    await page.route('**/api/v1/services/1',async route=>{
      const response=await route.fetch();
      const body=await response.json();
      body.data.snapshot.data.observed_at=String(Math.floor(Date.now()/1000));
      await route.fulfill({response,body:JSON.stringify(body)});
    });
    await page.goto(origin+'/marketplace/1',{waitUntil:'networkidle'});
    await page.getByRole('button',{name:'Connect wallet',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Connect your wallet'})).toBeHidden();
    await page.getByRole('button',{name:'1,000 units',exact:true}).click();
    await page.getByRole('button',{name:'Review & purchase'}).click();
    const dialog=page.getByRole('dialog',{name:'Review & purchase'});
    await expect(dialog.getByRole('button',{name:'Review in wallet & sign'})).toBeEnabled({timeout:45000});
    await page.evaluate(next=>{window.__walletHarness.flipAccountOnNextNetworkCheck=next;},provider);
    await dialog.getByRole('button',{name:'Review in wallet & sign'}).click();
    await expect(page.locator('.toast')).toContainText('Wallet account changed. Review the action again.');
    const requests=await page.evaluate(()=>window.__walletHarness.requests);
    assert(!requests.includes('SUBMIT_TRANSACTION'));
    assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('bs-pending:')).length),0);
    checks.push('Account switch during transaction preparation blocks the extension signing prompt');
    await page.unrouteAll({behavior:'wait'});
    await context.close();
  }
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
    await page.unrouteAll({behavior:'wait'});
    await context.close();
  }
  {
    const {context,page}=await pageWithWallet({network:testnet});
    await page.goto(origin+'/settings',{waitUntil:'networkidle'});
    await page.locator('#main-content').getByRole('button',{name:'Connect wallet',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Connect your wallet'})).toBeHidden();
    await page.evaluate(next=>{window.__walletHarness.flipAccountOnNextNetworkCheck=next;},provider);
    await page.getByRole('button',{name:'Sign in with wallet'}).click();
    await expect(page.locator('#main-content')).toContainText('Your wallet account changed. Start sign-in again.');
    const requests=await page.evaluate(()=>window.__walletHarness.requests);
    assert(!requests.includes('SUBMIT_BLOB'));
    checks.push('Account switch after authentication challenge blocks message signing');
    await page.unrouteAll({behavior:'wait'});
    await context.close();
  }
  console.log(JSON.stringify({origin,mode:'isolated Freighter message harness',liveBalanceChecks:live,checks,passed:checks.length===(live?9:5)},null,2));
}finally{await browser.close();}
