import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {Address,TransactionBuilder,scValToNative} from '@stellar/stellar-sdk';
import {identity} from '../../scripts/testnet-lib.mjs';
import {BlindSignalClient} from '../../packages/sdk/src/index.ts';
import {canonicalJson,wire} from '../../packages/schemas/src/index.ts';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const origin='https://blind-signal.vercel.app',apiOrigin='https://blind-signal-api.vercel.app';
const provider=identity('provider-browser');
assert.notEqual(provider.publicKey(),'GBGEDUWQXKYB5P5T7PB6Z46J3B4LH4M27CXQG4U3T7ZX2MA4C6D7PMSC');
const chain=new BlindSignalClient(manifest);
await chain.verifyDeployment();
const statePath='private/provider-profile-live-2026-12-23.json';
const evidencePath='docs/evidence/ui/provider-profile-live-2026-12-23.json';
const target={title:'BlindSignal Browser Test Provider',description:'Dedicated synthetic provider for independently reproducible browser proving and settlement checks. No real customer records. Testnet assets only.',kind:'provider',version:1,address:provider.publicKey(),provenance:'PROVIDER_SELF_ATTESTED'};
const metadataHash=createHash('sha256').update(canonicalJson(target)).digest('hex');
const current=await chain.getProvider(provider.publicKey());
const service=await chain.getService(7n);
assert.equal(service.provider,provider.publicKey());assert.equal(service.active,false);
const state=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')):{deploymentId:manifest.deploymentId,provider:provider.publicKey(),active:current.active,priorMetadataHash:Buffer.from(current.metadata_hash).toString('hex'),service:wire(service),metadataHash};
assert.equal(state.deploymentId,manifest.deploymentId);assert.equal(state.provider,provider.publicKey());assert.equal(state.metadataHash,metadataHash);
assert.equal(current.active,state.active);
assert.deepEqual(wire(service),state.service);
function save(){const tmp=statePath+'.tmp';writeFileSync(tmp,JSON.stringify(state),{mode:0o600});renameSync(tmp,statePath);}
save();
const replay=!!state.transaction;
if(state.transaction){
  const prior=await chain.server.getTransaction(state.transaction.hash);
  assert.equal(prior.status,'SUCCESS','Reconcile the original profile transaction before replaying this check');
}
const browser=await chromium.launch({headless:true});
const pageErrors=[],requests=[];
let signedNotAutoSubmitted=false,reviewMatches=false;
try{
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const page=await context.newPage();page.on('pageerror',error=>pageErrors.push(error.message));
  await page.exposeBinding('__providerProfileWallet',async(_source,request)=>{
    requests.push(request.type);
    if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:provider.publicKey()};
    if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
    if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
    if(request.type==='SUBMIT_BLOB'){
      assert.equal(request.accountToSign,provider.publicKey());assert.equal(request.networkPassphrase,manifest.networkPassphrase);
      const message=JSON.parse(request.blob);assert.equal(message.domain,origin);assert.equal(message.address,provider.publicKey());assert.equal(message.network,manifest.networkPassphrase);assert.equal(message.deploymentId,manifest.deploymentId);
      const digest=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(request.blob)])).digest();
      return {signedBlob:Buffer.from(provider.sign(digest)).toString('base64'),signerAddress:provider.publicKey()};
    }
    assert.equal(request.type,'SUBMIT_TRANSACTION');
    assert(!state.transaction,'RECONCILE_ORIGINAL_PROFILE_TRANSACTION');
    assert.equal(request.accountToSign,provider.publicKey());assert.equal(request.networkPassphrase,manifest.networkPassphrase);
    const tx=TransactionBuilder.fromXDR(request.transactionXdr,manifest.networkPassphrase);
    assert.equal(tx.source,provider.publicKey());assert.equal(tx.operations.length,1);assert(BigInt(tx.fee)<=10_000_000n,'FEE_ABOVE_ONE_TEST_XLM');
    const op=tx.operations[0];assert.equal(op.type,'invokeHostFunction');assert.equal(op.func.type,'hostFunctionTypeInvokeContract');
    const invocation=op.func.invokeContract;
    assert.equal(Address.fromScAddress(invocation.contractAddress).toString(),manifest.protocolId);
    assert.equal(invocation.functionName.toString(),'update_provider');
    const args=invocation.args.map(scValToNative);
    assert.equal(args[0],provider.publicKey());assert.equal(Buffer.from(args[1]).toString('hex'),metadataHash);assert.equal(args[2],state.active);
    tx.sign(provider);
    state.transaction={hash:Buffer.from(tx.hash()).toString('hex'),signedXdr:tx.toXDR()};save();
    return {signedTransaction:tx.toXDR(),signerAddress:provider.publicKey()};
  });
  await context.addInitScript(()=>{window.freighter=true;window.addEventListener('message',event=>{const request=event.data;if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;Promise.resolve(window.__providerProfileWallet(request)).then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin)).catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));});});
  await page.goto(`${origin}/provider`,{waitUntil:'networkidle',timeout:90000});
  await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
  await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).click();
  await expect(page.getByRole('heading',{name:'Public provider profile'})).toBeVisible({timeout:30000});
  if(!state.transaction){
    assert.equal(Buffer.from((await chain.getProvider(provider.publicKey())).metadata_hash).toString('hex'),state.priorMetadataHash);
    await page.getByLabel('Provider name',{exact:true}).fill(target.title);
    await page.getByRole('textbox',{name:/^Provider description/}).fill(target.description);
    await page.getByRole('button',{name:'Update provider profile',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Update provider profile'});
    await expect(dialog.getByRole('button',{name:'Review in wallet & sign'})).toBeEnabled({timeout:45000});
    await expect(dialog.getByText(metadataHash,{exact:true})).toBeVisible();
    reviewMatches=true;state.reviewMatches=true;save();
    await dialog.getByRole('button',{name:'Review in wallet & sign'}).click();
    await expect(dialog.getByRole('button',{name:'Submit signed transaction on Testnet'})).toBeVisible({timeout:30000});
    assert(state.transaction);
    assert.equal((await chain.server.getTransaction(state.transaction.hash)).status,'NOT_FOUND');
    signedNotAutoSubmitted=true;state.signedNotAutoSubmitted=true;save();
    await dialog.getByRole('button',{name:'Submit signed transaction on Testnet'}).click();
    await expect.poll(async()=>(await chain.server.getTransaction(state.transaction.hash)).status,{timeout:90000}).toBe('SUCCESS');
    await expect(page.getByRole('dialog',{name:'Confirmed on Testnet'}).getByRole('button',{name:'Done'})).toBeVisible({timeout:30000});
    await page.getByRole('dialog',{name:'Confirmed on Testnet'}).getByRole('button',{name:'Done'}).click();
  }
  const observed=await fetch(`${apiOrigin}/v1/transactions/observe`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({hash:state.transaction.hash}),signal:AbortSignal.timeout(120000)});
  assert.equal(observed.status,200);assert.equal((await observed.json()).status,'SUCCESS');
  const detail=await fetch(`${apiOrigin}/v1/providers/${provider.publicKey()}`,{signal:AbortSignal.timeout(30000)});
  assert.equal(detail.status,200);assert.deepEqual((await detail.json()).data.metadata,target);
  await page.reload({waitUntil:'networkidle'});
  await expect(page.getByLabel('Provider name',{exact:true})).toHaveValue(target.title,{timeout:30000});
  await expect(page.getByRole('textbox',{name:/^Provider description/})).toHaveValue(target.description);
  // Isolate a stale read-model response, then allow polling to fetch the real index.
  await page.route('**/api/v1/providers?*',async route=>{const response=await route.fetch();const body=await response.json();body.data=body.data.map(row=>row.address===provider.publicKey()?{...row,metadata:null}:row);await route.fulfill({response,json:body});},{times:1});
  await page.goto(`${origin}/providers`,{waitUntil:'networkidle'});
  await expect(page.getByRole('heading',{name:target.title})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:target.title})).toBeVisible({timeout:60000});
  await expect(page.getByText(target.description,{exact:true})).toBeVisible();
  const refreshed=page.waitForResponse(response=>response.url().includes('/api/v1/providers?')&&response.status()===200);
  await page.getByRole('button',{name:'Refresh providers'}).click();
  await refreshed;
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const accessibility=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  assert.deepEqual(accessibility.violations.map(item=>item.id),[]);
  await page.screenshot({path:'docs/evidence/ui/provider-profile-live-390-2026-12-23.png',fullPage:true});
  const after=await chain.getProvider(provider.publicKey());
  assert.equal(Buffer.from(after.metadata_hash).toString('hex'),metadataHash);assert.equal(after.active,state.active);
  assert.deepEqual(wire(await chain.getService(7n)),state.service);
  const txResponse=await fetch(`${manifest.horizonUrl}/transactions/${state.transaction.hash}`,{signal:AbortSignal.timeout(30000)});
  assert.equal(txResponse.status,200);const tx=await txResponse.json();assert.equal(tx.successful,true);assert.equal(tx.source_account,provider.publicKey());
  const effectsResponse=await fetch(`${manifest.horizonUrl}/transactions/${state.transaction.hash}/effects?limit=200`,{signal:AbortSignal.timeout(30000)});
  assert.equal(effectsResponse.status,200);const effects=await effectsResponse.json();assert.equal(effects._embedded.records.filter(effect=>effect.asset_code==='USDC'&&effect.asset_issuer===manifest.asset.issuer).length,0);
  assert.deepEqual(pageErrors,[]);
  const priorEvidence=existsSync(evidencePath)?JSON.parse(readFileSync(evidencePath,'utf8')):null;
  const evidence={observedAtUtc:new Date().toISOString(),network:'Stellar Testnet',deploymentId:manifest.deploymentId,provider:provider.publicKey(),metadata:target,metadataHash,transaction:{hash:state.transaction.hash,ledger:tx.ledger,closedAtUtc:tx.created_at,source:tx.source_account,feeChargedStroops:tx.fee_charged},activeUnchanged:state.active===after.active,service7Unchanged:true,officialUsdcEffects:0,profilePersistedAfterReload:true,directoryRendered:true,indexCatchupPoll:true,manualRefresh:true,isolatedStaleDirectoryResponse:true,reviewMatches:replay?state.reviewMatches??priorEvidence?.reviewMatches??null:reviewMatches,signedNotAutoSubmitted:replay?state.signedNotAutoSubmitted??priorEvidence?.signedNotAutoSubmitted??null:signedNotAutoSubmitted,replay,transactionSignaturesThisRun:requests.filter(type=>type==='SUBMIT_TRANSACTION').length,pageErrors,documentOverflow:false,automatedA11yViolations:0,signer:'ISOLATED_NODE_PROVIDER_BROWSER_IDENTITY_NOT_INSTALLED_VARIAL',scope:'Actual hosted UI profile update and on-chain metadata commitment using the dedicated synthetic provider identity. Does not establish installed Varial provider approval.',passed:true};
  writeFileSync(evidencePath,JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));
}finally{await browser.close();}
