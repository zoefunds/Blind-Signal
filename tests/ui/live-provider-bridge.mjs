import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {existsSync,readFileSync,openSync,writeSync,fsyncSync,closeSync,renameSync,copyFileSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
import {Address,TransactionBuilder,scValToNative} from '@stellar/stellar-sdk';
import {identity,horizon,USDC,Operation,classic,network,json,sealPrivate,openPrivate} from '../../scripts/testnet-lib.mjs';
import {BlindSignalClient} from '../../packages/sdk/src/index.ts';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const origin='https://blind-signal.vercel.app',provider=identity('provider-browser');
const statePath='private/ui-provider-bridge-intent.json',evidencePath='docs/evidence/ui/live-provider-bridge.json';
const state=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')):{deploymentId:manifest.deploymentId,address:provider.publicKey()};
assert.equal(state.deploymentId,manifest.deploymentId);assert.equal(state.address,provider.publicKey());
function save(){const temp=`${statePath}.tmp`,fd=openSync(temp,'w',0o600);try{writeSync(fd,JSON.stringify(state));fsyncSync(fd);}finally{closeSync(fd);}renameSync(temp,statePath);}
await network();const chain=new BlindSignalClient(manifest);await chain.verifyDeployment();
let account;
try{account=await horizon.loadAccount(provider.publicKey());}catch(e){if(e.response?.status!==404)throw e;const r=await fetch(`https://friendbot.stellar.org/?addr=${provider.publicKey()}`,{signal:AbortSignal.timeout(60000)});assert(r.ok,`Friendbot ${r.status}`);const funded=await r.json();state.friendbotHash=funded.hash;save();account=await horizon.loadAccount(provider.publicKey());}
if(!account.balances.some(b=>b.asset_code==='USDC'&&b.asset_issuer===USDC.getIssuer())){state.trustlineHash=await classic(provider,[Operation.changeTrust({asset:USDC,limit:'1000'})]);save();}
for(const key of ['register_provider','create_service','publish_snapshot','set_service_active'])if(state[key]){const t=await chain.server.getTransaction(state[key]);if(t.status!=='SUCCESS')throw new Error(`PRIOR_INTENT_RECONCILIATION_REQUIRED:${key}:${state[key]}:${t.status}`);if(key==='create_service'){const id=chain.abi.spec.funcResToNative(key,t.returnValue);assert.equal(typeof id,'bigint');state.serviceId=String(id);save();}}
const requests=[],pageErrors=[],postBodies=[];
const browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
 const page=await context.newPage();page.on('pageerror',e=>pageErrors.push(e.message));page.on('request',r=>{if(r.method()==='POST')postBodies.push(r.postData()??'');});
 await page.exposeBinding('__blindSignalProviderBridge',async(_source,request)=>{
  requests.push(request.type);
  if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:provider.publicKey()};
  if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
  if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
  if(request.type==='SUBMIT_BLOB'){
   assert.equal(request.accountToSign,provider.publicKey());assert.equal(request.networkPassphrase,manifest.networkPassphrase);
   const digest=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(request.blob)])).digest();
   return {signedBlob:Buffer.from(provider.sign(digest)).toString('base64'),signerAddress:provider.publicKey()};
  }
  if(request.type!=='SUBMIT_TRANSACTION')throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
  assert.equal(request.accountToSign,provider.publicKey());assert.equal(request.networkPassphrase,manifest.networkPassphrase);
  const tx=TransactionBuilder.fromXDR(request.transactionXdr,manifest.networkPassphrase);assert.equal(tx.source,provider.publicKey());assert.equal(tx.operations.length,1);
  const op=tx.operations[0];assert.equal(op.type,'invokeHostFunction');assert.equal(op.func.type,'hostFunctionTypeInvokeContract');assert.equal(Address.fromScAddress(op.func.invokeContract.contractAddress).toString(),manifest.protocolId);
  const method=op.func.invokeContract.functionName.toString();assert(['register_provider','create_service','publish_snapshot','set_service_active'].includes(method));assert(!state[method],`prior ${method} intent requires reconciliation`);
  const args=op.func.invokeContract.args.map(scValToNative);
  if(method==='register_provider')assert.equal(args[0],provider.publicKey());
  if(method==='create_service'){assert.equal(args[0],provider.publicKey());assert.equal(args[1].template_id,1);assert.equal(args[1].price,5_000_000n);}
  if(method==='publish_snapshot'){assert.equal(args[0],BigInt(state.serviceId));assert.equal(args[1].version,1n);}
  if(method==='set_service_active'){assert.equal(args[0],BigInt(state.serviceId));assert.equal(args[1],false);}
  state[method]=Buffer.from(tx.hash()).toString('hex');save();tx.sign(provider);return {signedTransaction:tx.toXDR(),signerAddress:provider.publicKey()};
 });
 await context.addInitScript(()=>{window.freighter=true;window.addEventListener('message',event=>{const request=event.data;if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;Promise.resolve(window.__blindSignalProviderBridge(request)).then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin)).catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));});});
 await page.goto(`${origin}/provider`,{waitUntil:'networkidle',timeout:90000});
 await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
 await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).click();
 await expect(page.getByText('Your services')).toBeVisible({timeout:30000});
 if(!state.register_provider){
  await expect(page.getByText('Register your provider identity')).toBeVisible();
  await page.getByLabel('Provider name',{exact:true}).fill('Synthetic browser provider');
  await page.getByLabel('Provider description',{exact:true}).fill('Public synthetic Testnet provider for the local browser acceptance harness.');
  await page.getByRole('button',{name:'Register provider'}).click();
  const dialog=page.getByRole('dialog',{name:'Register provider'});await expect(dialog.getByRole('button',{name:'Review in wallet & sign'})).toBeEnabled({timeout:45000});await dialog.getByRole('button',{name:'Review in wallet & sign'}).click();await expect(page.getByRole('heading',{name:'Register your provider identity'})).toHaveCount(0,{timeout:90000});
 }
 if(!state.create_service){
  await page.goto(`${origin}/provider/services/new`,{waitUntil:'networkidle'});
  await page.getByLabel('Exact SKU').fill('BS-PROVIDER-BROWSER-01');
  await page.getByRole('button',{name:'Continue'}).click();
  await page.getByLabel('Public service title').fill('Browser verified synthetic inventory');
  await page.getByLabel('Description').fill('Synthetic Testnet provider registration and local proof workflow.');
  await page.getByRole('button',{name:'Continue'}).click();
  await page.getByRole('button',{name:'Publish service'}).last().click();
  const dialog=page.getByRole('dialog',{name:'Publish service'});await expect(dialog.getByRole('button',{name:'Review in wallet & sign'})).toBeEnabled({timeout:45000});await dialog.getByRole('button',{name:'Review in wallet & sign'}).click();await expect(page).toHaveURL(/\/provider\/services\/\d+/,{timeout:120000});
  state.serviceId=page.url().match(/\/provider\/services\/(\d+)/)?.[1];assert(state.serviceId);save();
 }
 if(!state.publish_snapshot){
  await page.goto(`${origin}/provider/services/${state.serviceId}`,{waitUntil:'networkidle'});
  const backupSecretPath=`private/provider-browser-backup-${state.serviceId}.enc.json`;
  const material=existsSync(backupSecretPath)?openPrivate(backupSecretPath):{values:Array.from({length:16},()=>String(randomBytes(4).readUInt32BE(0))),password:randomBytes(24).toString('base64url')};
  if(!existsSync(backupSecretPath))sealPrivate(backupSecretPath,material);
  const {values,password:backupPassword}=material;
  await page.getByLabel('Local dataset JSON').setInputFiles({name:'synthetic-private.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(values))});
  await expect(page.getByText('16 validated uint32 values')).toBeVisible({timeout:90000});
  await page.getByLabel('Local backup passphrase').fill(backupPassword);
  const downloadPromise=page.waitForEvent('download');await page.getByRole('button',{name:'Download encrypted backup'}).click();const download=await downloadPromise;
  const backupPath=`private/provider-browser-snapshot-${state.serviceId}-v1.encrypted.json`;copyFileSync(await download.path(),backupPath);
  state.backupPath=backupPath;save();
  await page.getByRole('button',{name:'Publish snapshot commitment'}).click();
  const dialog=page.getByRole('dialog',{name:'Publish snapshot commitment'});await expect(dialog.getByRole('button',{name:'Review in wallet & sign'})).toBeEnabled({timeout:45000});await dialog.getByRole('button',{name:'Review in wallet & sign'}).click();await expect(page.getByText('v1',{exact:true})).toBeVisible({timeout:90000});assert(state.publish_snapshot,'snapshot signature was not recorded');
 }
 if(!state.set_service_active){
  await page.goto(`${origin}/provider/services/${state.serviceId}`,{waitUntil:'networkidle'});
  await page.getByRole('button',{name:'Deactivate service'}).click();const dialog=page.getByRole('dialog',{name:'Deactivate service'});await expect(dialog.getByRole('button',{name:'Review in wallet & sign'})).toBeEnabled({timeout:45000});await dialog.getByRole('button',{name:'Review in wallet & sign'}).click();await expect(page.getByRole('dialog',{name:'Confirmed on Testnet'}).getByRole('button',{name:'Done'})).toBeVisible({timeout:90000});await page.getByRole('dialog',{name:'Confirmed on Testnet'}).getByRole('button',{name:'Done'}).click();await expect(page.getByRole('button',{name:'Reactivate service'})).toBeVisible({timeout:30000});
 }
 await page.goto(`${origin}/provider/services/${state.serviceId}`,{waitUntil:'networkidle'});
 await expect(page.getByText('v1',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Reactivate service'})).toBeVisible();
 if(!state.privacyProbeDone){
  const material=openPrivate(`private/provider-browser-backup-${state.serviceId}.enc.json`);
  await page.getByLabel('Local dataset JSON').setInputFiles({name:'synthetic-private.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(material.values))});
  await expect(page.getByText('16 validated uint32 values')).toBeVisible({timeout:90000});
  state.privateInputLeak=postBodies.some(body=>material.values.some(value=>body.includes(value))||body.includes('synthetic-private.json'));
  state.privacyProbeDone=true;save();
 }
}finally{await browser.close();}
const service=await chain.getService(BigInt(state.serviceId));const snapshot=await chain.getSnapshot(BigInt(state.serviceId),1n);assert.equal(service.provider,provider.publicKey());assert.equal(service.latest,1n);assert.equal(service.active,false);assert.deepEqual(pageErrors,[]);
const privateBackup=existsSync(state.backupPath)?readFileSync(state.backupPath,'utf8'):'';assert(privateBackup.includes('ciphertext'));assert(!privateBackup.includes('values'));
const encrypted=JSON.parse(privateBackup),material=openPrivate(`private/provider-browser-backup-${state.serviceId}.enc.json`);
const keyMaterial=await crypto.subtle.importKey('raw',new TextEncoder().encode(material.password),'PBKDF2',false,['deriveKey']);
const backupKey=await crypto.subtle.deriveKey({name:'PBKDF2',salt:Buffer.from(encrypted.salt,'hex'),iterations:encrypted.iterations,hash:'SHA-256'},keyMaterial,{name:'AES-GCM',length:256},false,['decrypt']);
const decrypted=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:Buffer.from(encrypted.iv,'hex')},backupKey,Buffer.from(encrypted.ciphertext,'hex'))));
assert.deepEqual(decrypted.values,material.values);const publishedRoot=BigInt(`0x${Buffer.from(snapshot.data.root).toString('hex')}`);assert.equal(BigInt(decrypted.root),publishedRoot);
const privateInputLeak=state.privateInputLeak;assert.equal(state.privacyProbeDone,true);assert.equal(privateInputLeak,false);
const txs={};for(const key of ['register_provider','create_service','publish_snapshot','set_service_active']){const t=await chain.server.getTransaction(state[key]);assert.equal(t.status,'SUCCESS');txs[key]={hash:state[key],ledger:t.ledger};}
const setup={};for(const [name,hash] of [['friendbot',state.friendbotHash],['trustline',state.trustlineHash]])if(hash){const tx=await horizon.transactions().transaction(hash).call();assert.equal(tx.successful,true);setup[name]={hash,ledger:tx.ledger_attr};}
const indexedResponse=await fetch(`https://blind-signal-api.vercel.app/v1/services/${state.serviceId}`,{signal:AbortSignal.timeout(15000)});assert.equal(indexedResponse.status,200);const indexed=(await indexedResponse.json()).data;assert.equal(indexed.provider,provider.publicKey());assert.equal(indexed.latest,'1');assert.equal(indexed.active,false);
const evidence={network:'Stellar Testnet',deploymentId:manifest.deploymentId,provider:provider.publicKey(),serviceId:state.serviceId,snapshotVersion:String(service.latest),encryptedBackupRootMatchesChain:true,active:false,indexedService:{id:indexed.id,latest:indexed.latest,active:indexed.active,metadataTitle:indexed.metadata?.title},accountSetup:setup,transactions:txs,encryptedBackupStoredLocally:true,privateInputLeak,privacyProbe:'LOCAL_IMPORT_FOR_UNPUBLISHED_NEXT_VERSION',pageErrors,walletBridge:'ISOLATED_NODE_SIGNER_NOT_INSTALLED_FREIGHTER',replayWalletRequestTypes:[...new Set(requests)],passed:true};
json(evidencePath,evidence);console.log(JSON.stringify(evidence));
