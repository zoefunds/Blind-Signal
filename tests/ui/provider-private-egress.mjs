import assert from 'node:assert/strict';
import {createHash,randomBytes,webcrypto} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import {identity} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

// This uses the existing local test provider only for message authentication.
// It never requests a transaction signature, publishes a snapshot, or sends money.
const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const serviceId='7';
const isolatedAuth=process.argv.includes('--isolated-auth');
const provider=isolatedAuth?null:identity('provider-browser');
const serviceResponse=await fetch(`https://blind-signal-api.vercel.app/v1/services/${serviceId}`,{signal:AbortSignal.timeout(30000)});
assert.equal(serviceResponse.status,200,'Public service lookup failed');
const providerAddress=(await serviceResponse.json()).data.provider;
if(provider)assert.equal(provider.publicKey(),providerAddress,'Local provider identity does not own service');
const values=Array.from({length:16},()=>String(randomBytes(4).readUInt32BE(0)));
const password=randomBytes(32).toString('base64url');
const browser=await chromium.launch({headless:true});
const observed=[],errors=[],walletRequests=[];
try{
  const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await page.exposeBinding('__blindSignalPrivateEgressWallet',async(_source,request)=>{
    walletRequests.push(request.type);
    if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:providerAddress};
    if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
    if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
    if(request.type==='SUBMIT_BLOB'){
      assert(provider,'Isolated auth fixture must not request message signing');
      assert.equal(request.accountToSign,providerAddress);
      assert.equal(request.networkPassphrase,manifest.networkPassphrase);
      const digest=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(request.blob)])).digest();
      return {signedBlob:Buffer.from(provider.sign(digest)).toString('base64'),signerAddress:providerAddress};
    }
    throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
  });
  if(isolatedAuth){
    await page.route('**/api/v1/auth/session',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({address:providerAddress})}));
  }
  await context.addInitScript(({isolatedAuth,providerAddress})=>{
    window.freighter=true;
    if(isolatedAuth)sessionStorage.setItem('bs-wallet',providerAddress);
    window.addEventListener('message',event=>{
      const request=event.data;
      if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
      Promise.resolve(window.__blindSignalPrivateEgressWallet(request))
        .then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin))
        .catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));
    });
  },{isolatedAuth,providerAddress});
  const response=await page.goto(`${origin}/provider/services/${serviceId}`,{waitUntil:'networkidle',timeout:90000});
  assert.equal(response.status(),200);
  if(!isolatedAuth){
    await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
    await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).click();
  }
  await expect(page.getByRole('heading',{name:'Local-only snapshot import'})).toBeVisible({timeout:30000});
  page.on('request',request=>observed.push({url:request.url(),method:request.method(),body:request.postData()??''}));
  await page.getByLabel('Local dataset JSON').setInputFiles({name:'synthetic-private.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(values))});
  await expect(page.getByText('16 validated uint32 values')).toBeVisible({timeout:90000});
  const backupButton=page.getByRole('button',{name:'Download encrypted backup'});
  await page.getByLabel('Local backup passphrase').fill('short');
  await backupButton.click();
  await expect(page.getByText('Use a backup passphrase of at least 12 characters. Keep it separate from the encrypted file.')).toBeVisible();
  await page.getByLabel('Local backup passphrase').fill(password);
  await page.evaluate(()=>Object.defineProperty(crypto.subtle,'encrypt',{configurable:true,value:async()=>{throw new Error('ISOLATED_CRYPTO_FAILURE');}}));
  await backupButton.click();
  await expect(page.getByText('Local backup encryption failed. Check browser support and retry. Private values were not uploaded.')).toBeVisible();
  await expect(backupButton).toBeEnabled();
  await expect(page.getByRole('button',{name:'Publish snapshot commitment'})).toBeDisabled();
  await page.evaluate(()=>Reflect.deleteProperty(crypto.subtle,'encrypt'));
  const pendingDownload=page.waitForEvent('download');
  await backupButton.click();
  const download=await pendingDownload;
  await expect(page.getByRole('button',{name:'Publish snapshot commitment'})).toBeEnabled();
  await expect(page.getByText('Local backup encryption failed. Check browser support and retry. Private values were not uploaded.')).toHaveCount(0);
  const encoded=await readFile(await download.path(),'utf8');
  const backup=JSON.parse(encoded);
  assert.equal(backup.deploymentId,manifest.deploymentId);
  assert.equal(backup.serviceId,serviceId);
  assert.equal(backup.kdf,'PBKDF2-SHA256');
  assert.equal(backup.iterations,600000);
  assert.equal(typeof backup.ciphertext,'string');
  assert(!encoded.includes(password));
  for(const value of values)assert(!encoded.includes(value),'Plaintext value in backup');
  const keyMaterial=await webcrypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
  const key=await webcrypto.subtle.deriveKey({name:'PBKDF2',salt:Buffer.from(backup.salt,'hex'),iterations:backup.iterations,hash:'SHA-256'},keyMaterial,{name:'AES-GCM',length:256},false,['decrypt']);
  const decrypted=JSON.parse(new TextDecoder().decode(await webcrypto.subtle.decrypt({name:'AES-GCM',iv:Buffer.from(backup.iv,'hex')},key,Buffer.from(backup.ciphertext,'hex'))));
  assert(Array.isArray(decrypted.values)&&decrypted.values.length===values.length&&decrypted.values.every((value,index)=>value===values[index]),'Local backup roundtrip mismatch');
  await page.route(`**/api/v1/services/${serviceId}`,async route=>{
    const response=await route.fetch();
    const body=await response.json();
    body.data.latest=String(BigInt(body.data.latest)+1n);
    await route.fulfill({response,contentType:'application/json',body:JSON.stringify(body)});
  });
  await expect(page.getByText('This local commitment no longer matches the service and next snapshot version. Import the exact dataset again before publishing.')).toBeVisible({timeout:30000});
  await expect(page.getByRole('button',{name:'Publish snapshot commitment'})).toBeDisabled();
  await page.goto(`${origin}/provider/services/1`,{waitUntil:'networkidle'});
  await expect(page.getByText('Provider wallet required')).toBeVisible();
  await page.goto(`${origin}/provider/services/${serviceId}`,{waitUntil:'networkidle'});
  await expect(page.getByRole('button',{name:'Publish snapshot commitment'})).toHaveCount(0);
  const leaks=observed.filter(request=>{
    const payload=request.url+'\n'+request.body;
    return payload.includes(password)||payload.includes('synthetic-private.json')||values.some(value=>payload.includes(value));
  });
  assert.deepEqual(leaks.map(request=>new URL(request.url).origin),[],'Private input in outbound browser request');
  assert(!walletRequests.includes('SUBMIT_TRANSACTION'));
  assert.equal(errors.length,0,'Browser page error during private import/export');
  const evidence={observedAtUtc:new Date().toISOString(),origin,network:'Stellar Testnet',serviceId,mode:isolatedAuth?'PUBLIC_SERVICE_WITH_ISOLATED_AUTH_SESSION_FIXTURE':'LOCAL_SYNTHETIC_INPUT_WITH_ISOLATED_NODE_MESSAGE_SIGNER',requestCountAfterImport:observed.length,requestMethods:[...new Set(observed.map(request=>request.method))],privateValueOrPassphraseInOutboundRequest:false,shortPassphraseRejected:true,isolatedCryptoFailureShowsRetry:true,publishBlockedBeforeBackup:true,backupEncrypted:true,backupDecryptsToOriginalLocalValues:true,isolatedSnapshotVersionDriftBlockedPublish:true,serviceNavigationClearedLocalSnapshot:true,transactionSigningRequests:0,pageErrorCount:errors.length,limits:'Browser requests observed during one import/export run; crypto failure and snapshot-version drift were injected only in the isolated test; not a proof against future compromised trusted scripts or unobserved channels',passed:true};
  await writeFile(`docs/evidence/ui/provider-private-egress${isolatedAuth?'-reproducible':''}-${new Date().toISOString().slice(0,10)}.json`,JSON.stringify(evidence,null,2)+'\n');
  console.log(JSON.stringify(evidence));
  await context.close();
}finally{await browser.close();}
