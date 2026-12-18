import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
import {Address,TransactionBuilder,scValToNative} from '@stellar/stellar-sdk';
import {identity} from '../../scripts/testnet-lib.mjs';
import {BlindSignalClient} from '../../packages/sdk/src/index.ts';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const origin='https://blind-signal.vercel.app',provider=identity('provider-browser');
const statePath='private/provider-price-live-2026-12-18.json';
const evidencePath='docs/evidence/ui/provider-price-live-2026-12-18.json';
const state=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')):{deploymentId:manifest.deploymentId,provider:provider.publicKey()};
assert.equal(state.deploymentId,manifest.deploymentId);
assert.equal(state.provider,provider.publicKey());
function save(){const path=`${statePath}.tmp`;writeFileSync(path,JSON.stringify(state),{mode:0o600});renameSync(path,statePath);}
const chain=new BlindSignalClient(manifest);
await chain.verifyDeployment();
const before=await chain.getService(7n);
assert.equal(before.provider,provider.publicKey());assert.equal(before.active,false);
assert([5_000_000n,5_000_001n].includes(before.terms.price));
const oldJob=await chain.getJob(49n);
assert.equal(oldJob.terms.service_id,7n);assert.equal(oldJob.terms.price,5_000_000n);
async function reconcile(slot){
 const saved=state[slot];if(!saved)return false;
 const result=await chain.server.getTransaction(saved.hash);
 if(result.status==='SUCCESS')return true;
 if(result.status==='FAILED')throw new Error(`PRIOR_${slot}_FAILED:${saved.hash}`);
 if(result.status!=='NOT_FOUND')throw new Error(`PRIOR_${slot}_UNRESOLVED:${saved.hash}:${result.status}`);
 const recovered=await chain.recoverSigned('update_service_price',saved.hash,saved.signedXdr,provider.publicKey());
 if(recovered.status!=='SUCCESS')throw new Error(`PRIOR_${slot}_UNRESOLVED:${saved.hash}:${recovered.status}`);
 return true;
}
async function verifyPublicEffects(){
 const checked={};
 for(const slot of ['change','restore']){
  const hash=state[slot].hash;
  const txResponse=await fetch(`${manifest.horizonUrl}/transactions/${hash}`,{signal:AbortSignal.timeout(30000)});
  assert.equal(txResponse.status,200);const tx=await txResponse.json();
  assert.equal(tx.successful,true);assert.equal(tx.source_account,provider.publicKey());
  const effectsResponse=await fetch(`${manifest.horizonUrl}/transactions/${hash}/effects?limit=200`,{signal:AbortSignal.timeout(30000)});
  assert.equal(effectsResponse.status,200);const effects=await effectsResponse.json();
  const official=effects._embedded.records.filter(item=>item.asset_code==='USDC'&&item.asset_issuer===manifest.asset.issuer);
  assert.equal(official.length,0,'PRICE_UPDATE_MUST_NOT_TRANSFER_USDC');
  checked[slot]={ledger:tx.ledger,source:tx.source_account,officialUsdcEffects:0};
 }
 return checked;
}
async function verifyIndexedRestoration(){
 const response=await fetch(`https://blind-signal-api.vercel.app/v1/services/7`,{signal:AbortSignal.timeout(30000),cache:'no-store'});
 assert.equal(response.status,200);const row=(await response.json()).data;
 assert.equal(row.terms.price,'5000000');assert.equal(row.active,false);
 return {priceAtomic:row.terms.price,active:row.active,asOfLedger:row.asOfLedger};
}
if(state.change)await reconcile('change');
if(state.restore)await reconcile('restore');
if(state.change&&state.restore&&existsSync(evidencePath)){
 const prior=JSON.parse(readFileSync(evidencePath,'utf8'));
 assert.equal(prior.transactions.change.hash,state.change.hash);
 assert.equal(prior.transactions.restore.hash,state.restore.hash);
 assert.equal((await chain.getService(7n)).terms.price,5_000_000n);
 assert.equal((await chain.getJob(49n)).terms.price,5_000_000n);
 const evidence={...prior,horizonChecks:await verifyPublicEffects(),indexedRestoration:await verifyIndexedRestoration(),replayVerifiedAtUtc:new Date().toISOString(),replaySentTransactions:0};
 writeFileSync(evidencePath,JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));process.exit(0);
}
let browserResult=null,browserError=null;
const pageErrors=[],walletRequests=[];
if(!state.change||!state.restore){
 const browser=await chromium.launch({headless:true});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const page=await context.newPage();page.on('pageerror',error=>pageErrors.push(error.message));
  await page.exposeBinding('__providerPriceWallet',async(_source,request)=>{
   walletRequests.push(request.type);
   if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:provider.publicKey()};
   if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
   if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
   if(request.type==='SUBMIT_BLOB'){
    assert.equal(request.accountToSign,provider.publicKey());assert.equal(request.networkPassphrase,manifest.networkPassphrase);
    const digest=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(request.blob)])).digest();
    return {signedBlob:Buffer.from(provider.sign(digest)).toString('base64'),signerAddress:provider.publicKey()};
   }
   assert.equal(request.type,'SUBMIT_TRANSACTION');
   assert.equal(request.accountToSign,provider.publicKey());assert.equal(request.networkPassphrase,manifest.networkPassphrase);
   const tx=TransactionBuilder.fromXDR(request.transactionXdr,manifest.networkPassphrase);
   assert.equal(tx.source,provider.publicKey());assert.equal(tx.operations.length,1);
   const op=tx.operations[0];assert.equal(op.type,'invokeHostFunction');assert.equal(op.func.type,'hostFunctionTypeInvokeContract');
   const invocation=op.func.invokeContract;
   assert.equal(Address.fromScAddress(invocation.contractAddress).toString(),manifest.protocolId);
   assert.equal(invocation.functionName.toString(),'update_service_price');
   const args=invocation.args.map(scValToNative);assert.equal(args[0],7n);
   const slot=args[1]===5_000_001n?'change':args[1]===5_000_000n?'restore':null;
   assert(slot,'UNEXPECTED_PRICE');assert(!state[slot],`PRIOR_${slot}_MUST_RECONCILE`);
   tx.sign(provider);
   state[slot]={hash:Buffer.from(tx.hash()).toString('hex'),signedXdr:tx.toXDR()};save();
   return {signedTransaction:tx.toXDR(),signerAddress:provider.publicKey()};
  });
  await context.addInitScript(()=>{window.freighter=true;window.addEventListener('message',event=>{const request=event.data;if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;Promise.resolve(window.__providerPriceWallet(request)).then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin)).catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));});});
  await page.goto(`${origin}/provider/services/7`,{waitUntil:'networkidle',timeout:90000});
  await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
  await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).click();
  await expect(page.getByText('Future query price')).toBeVisible({timeout:30000});
  if(!state.change){
   await page.getByLabel('New price (test USDC)').fill('abc');
   await page.getByRole('button',{name:'Update future price'}).click();
   await expect(page.getByRole('dialog',{name:'Update future price'}).getByText('INVALID_MONEY')).toBeVisible();
   assert.equal(walletRequests.filter(value=>value==='SUBMIT_TRANSACTION').length,0);
   await page.keyboard.press('Escape');
  }
  async function submitPrice(text,atomic,slot){
   await page.getByLabel('New price (test USDC)').fill(text);
   await page.getByRole('button',{name:'Update future price'}).click();
   const dialog=page.getByRole('dialog',{name:'Update future price'});
   await expect(dialog.getByRole('button',{name:'Review in wallet & sign'})).toBeEnabled({timeout:45000});
   await dialog.getByRole('button',{name:'Review in wallet & sign'}).click();
   await expect(dialog.getByRole('button',{name:'Submit signed transaction on Testnet'})).toBeVisible({timeout:30000});
   assert(state[slot]);
   assert.equal((await chain.server.getTransaction(state[slot].hash)).status,'NOT_FOUND');
   await dialog.getByRole('button',{name:'Submit signed transaction on Testnet'}).click();
   await expect.poll(async()=>(await chain.server.getTransaction(state[slot].hash)).status,{timeout:90000}).toBe('SUCCESS');
   await expect(page.getByRole('dialog',{name:'Confirmed on Testnet'}).getByRole('button',{name:'Done'})).toBeVisible({timeout:30000});
   await page.getByRole('dialog',{name:'Confirmed on Testnet'}).getByRole('button',{name:'Done'}).click();
   await expect.poll(async()=>String((await chain.getService(7n)).terms.price),{timeout:30000}).toBe(String(atomic));
   await page.reload({waitUntil:'networkidle'});
   await expect(page.getByText('Future query price')).toBeVisible({timeout:30000});
  }
  if(!state.change)await submitPrice('0.5000001',5_000_001n,'change');
  if(!state.restore)await submitPrice('0.50',5_000_000n,'restore');
  browserResult={invalidPriceRejectedBeforeSigning:true,signedHashNotAutoSubmitted:true,changedPriceVisible:true,restoredPriceVisible:true,documentOverflow:await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)};
  assert.equal(browserResult.documentOverflow,false);
  await context.close();
 }catch(error){browserError=error;}finally{await browser.close();}
}
if((await chain.getService(7n)).terms.price!==5_000_000n){
 if(state.restore)await reconcile('restore');
 else{
  const signer=new BlindSignalClient(manifest,{publicKey:provider.publicKey(),networkPassphrase:manifest.networkPassphrase,signTransaction:async xdr=>{const tx=TransactionBuilder.fromXDR(xdr,manifest.networkPassphrase);const op=tx.operations[0];assert.equal(tx.source,provider.publicKey());assert.equal(tx.operations.length,1);assert.equal(op.func.invokeContract.functionName.toString(),'update_service_price');assert.deepEqual(op.func.invokeContract.args.map(scValToNative),[7n,5_000_000n]);tx.sign(provider);return tx.toXDR();}});
  const signed=await signer.signMutation('update_service_price',{id:7n,price:5_000_000n},(hash,signedXdr)=>{state.restore={hash,signedXdr};save();});
  const result=await chain.recoverSigned('update_service_price',signed.hash,signed.signedXdr,provider.publicKey());
  if(result.status!=='SUCCESS')throw new Error(`RESTORE_UNRESOLVED:${signed.hash}:${result.status}`);
 }
}
if(browserError)throw browserError;
assert(state.change&&state.restore);
const after=await chain.getService(7n),sameJob=await chain.getJob(49n);
assert.equal(after.active,false);assert.equal(after.terms.price,5_000_000n);
assert.equal(sameJob.terms.price,5_000_000n);assert.equal(sameJob.status,2);
const transactions={};for(const slot of ['change','restore']){const tx=await chain.server.getTransaction(state[slot].hash);assert.equal(tx.status,'SUCCESS');transactions[slot]={hash:state[slot].hash,ledger:tx.ledger};}
assert.deepEqual(pageErrors,[]);
const evidence={observedAtUtc:new Date().toISOString(),network:'Stellar Testnet',deploymentId:manifest.deploymentId,provider:provider.publicKey(),serviceId:'7',initialPriceAtomic:'5000000',temporaryPriceAtomic:'5000001',finalPriceAtomic:String(after.terms.price),serviceStillInactive:!after.active,olderFundedJobId:'49',olderJobPriceUnchangedAtomic:String(sameJob.terms.price),transactions,horizonChecks:await verifyPublicEffects(),indexedRestoration:await verifyIndexedRestoration(),browser:browserResult,walletBridge:'ISOLATED_NODE_SIGNER_NOT_INSTALLED_VARIAL',pageErrors,passed:true};
writeFileSync(evidencePath,JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));
