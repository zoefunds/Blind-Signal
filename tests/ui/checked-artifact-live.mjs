import assert from 'node:assert/strict';
import {createHash,randomBytes,webcrypto} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync,renameSync,openSync,writeSync,fsyncSync,closeSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
import {Address,TransactionBuilder,scValToNative} from '@stellar/stellar-sdk';
import {BlindSignalClient} from '../../packages/sdk/src/index.ts';
import {commitment,fieldBytes,randomField} from '../../packages/zk/encoding.mjs';
import {openBrowserBackup} from '../../apps/provider/src/browser-backup.ts';
import {identity,openPrivate,read,SAC,json} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const runId=process.argv[2];
if(!runId||!/^[a-z0-9-]{1,48}$/.test(runId))throw new Error('RUN_ID_REQUIRED');
assert.equal(manifest.networkPassphrase,'Test SDF Network ; September 2015');
assert.equal(manifest.asset.issuer,'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5');
const origin='https://blind-signal.vercel.app',serviceId=7n;
const statePath=`private/checked-artifact-live-${runId}.json`;
const backupPath=`private/provider-browser-snapshot-7-v2-${runId}.encrypted.json`;
const originalBackupPath='private/provider-browser-snapshot-7-v1.encrypted.json';
const password=openPrivate('private/provider-browser-backup-7.enc.json').password;
const buyer=identity('buyer'),provider=identity('provider-browser');
const signer=key=>({publicKey:key.publicKey(),networkPassphrase:manifest.networkPassphrase,signTransaction:async xdr=>{const tx=TransactionBuilder.fromXDR(xdr,manifest.networkPassphrase);tx.sign(key);return tx.toXDR();}});
const buyerClient=new BlindSignalClient(manifest,signer(buyer)),providerClient=new BlindSignalClient(manifest,signer(provider));
await buyerClient.verifyDeployment();
const currentService=await providerClient.getService(serviceId);
assert.equal(currentService.provider,provider.publicKey());
const state=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')):{runId,serviceId:String(serviceId),buyer:buyer.publicKey(),provider:provider.publicKey(),deploymentId:manifest.deploymentId};
assert.equal(state.runId,runId);assert.equal(state.serviceId,'7');assert.equal(state.buyer,buyer.publicKey());assert.equal(state.provider,provider.publicKey());assert.equal(state.deploymentId,manifest.deploymentId);
function save(){const temp=`${statePath}.tmp`,fd=openSync(temp,'w',0o600);try{writeSync(fd,JSON.stringify(state));fsyncSync(fd);}finally{closeSync(fd);}renameSync(temp,statePath);}
save();
async function confirmed(hash){const tx=await buyerClient.server.getTransaction(hash);if(tx.status!=='SUCCESS')throw new Error(`PRIOR_INTENT_REQUIRES_RECONCILIATION:${hash}:${tx.status}`);return tx;}
async function mutate(client,method,args,key){if(state[key])return confirmed(state[key]);const result=await client.mutate(method,args,hash=>{state[key]=hash;save();});if(result.status!=='SUCCESS')throw new Error(`PENDING_RECONCILE_BEFORE_RETRY:${result.hash}`);return confirmed(result.hash);}
async function balance(address){return BigInt(await read(identity('deployer'),SAC,'balance',[Address.fromString(address).toScVal()]));}
async function balances(){return {buyer:String(await balance(buyer.publicKey())),provider:String(await balance(provider.publicKey())),treasury:String(await balance(manifest.treasury)),escrow:String(await balance(manifest.protocolId))};}
if(!existsSync(backupPath)){
 assert.equal(currentService.latest,1n,'Unexpected service version: reconcile before publishing');
 const old=await openBrowserBackup(originalBackupPath,password,manifest,serviceId);
 assert.equal(old.snapshot_version,'1');
 assert.equal(await commitment(old),old.root,'Original private backup must match its own commitment');
 const oldOnChain=await providerClient.getSnapshot(serviceId,1n);
 assert.equal(old.root,BigInt(`0x${Buffer.from(oldOnChain.data.root).toString('hex')}`).toString());
 const next={...old,salt:randomField(),snapshot_version:'2'};
 next.root=await commitment(next);
 const salt=randomBytes(16),iv=randomBytes(12);
 const material=await webcrypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
 const key=await webcrypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt']);
 const ciphertext=await webcrypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(next)));
 writeFileSync(backupPath,JSON.stringify({schema:1,deploymentId:manifest.deploymentId,serviceId:'7',kdf:'PBKDF2-SHA256',iterations:600000,salt:salt.toString('hex'),iv:iv.toString('hex'),ciphertext:Buffer.from(ciphertext).toString('hex')}),{mode:0o600,flag:'wx'});
 state.root=next.root;save();
}
const snapshot=await openBrowserBackup(backupPath,password,manifest,serviceId);
assert.equal(snapshot.snapshot_version,'2');assert.equal(snapshot.root,state.root);assert.equal(await commitment(snapshot),state.root);
if(!state.snapshotHash){
 const ledger=await buyerClient.ledger();
 await mutate(providerClient,'publish_snapshot',{id:serviceId,params:{version:2n,root:fieldBytes(snapshot.root),observed_at:ledger.timestamp,provenance_hash:createHash('sha256').update('PROVIDER_SELF_ATTESTED_SYNTHETIC_BROWSER_PINNED_ARTIFACT_TEST').digest()}},'snapshotHash');
}
await confirmed(state.snapshotHash);
const chainSnapshot=await providerClient.getSnapshot(serviceId,2n);
assert.equal(Buffer.from(chainSnapshot.data.root).toString('hex'),Buffer.from(fieldBytes(snapshot.root)).toString('hex'));
if(!(await providerClient.getService(serviceId)).active)await mutate(providerClient,'set_service_active',{id:serviceId,active:true},'activationHash');
if(state.activationHash)await confirmed(state.activationHash);
if(!state.balancesBefore){state.balancesBefore=await balances();save();}
if(!state.fundingHash){
 const quote=await buyerClient.quote(serviceId,500n);
 assert.equal(quote.snapshot_version,2n);assert.equal(quote.price,5_000_000n);
 const {expiresAt:_expiry,fee:_fee,payout:_payout,asOfLedger:_ledger,...terms}=quote;
 const result=await buyerClient.createDirectJob(terms,(hash,signedXdr)=>{state.fundingHash=hash;state.fundingSignedXdr=signedXdr;save();});
 if(result.status!=='SUCCESS')throw new Error(`FUNDING_UNRESOLVED_RECONCILE:${result.hash}`);
 state.jobId=String(result.result);save();
}
const funding=await confirmed(state.fundingHash);
const jobId=String(buyerClient.abi.spec.funcResToNative('create_direct_job',funding.returnValue));
if(state.jobId)assert.equal(state.jobId,jobId);state.jobId=jobId;save();
let job=await buyerClient.getJob(BigInt(jobId));
assert.equal(job.terms.service_id,serviceId);assert.equal(job.terms.snapshot.data.version,2n);
if(!state.settlementHash&&job.status===1){
 const browser=await chromium.launch({headless:true});
 const artifactRequests={wasm:0,zkey:0,vk:0},walletRequests=[],pageErrors=[];
 try{
  const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage();
  page.on('pageerror',error=>pageErrors.push(error.message));
  page.on('request',request=>{const path=new URL(request.url()).pathname;if(path.endsWith('/prover/v1/threshold_sum_v1.wasm'))artifactRequests.wasm++;if(path.endsWith('/prover/v1/threshold.zkey'))artifactRequests.zkey++;if(path.endsWith('/prover/v1/verification_key.json'))artifactRequests.vk++;});
  await page.exposeBinding('__blindSignalProviderProofBridge',async(_source,request)=>{
   walletRequests.push(request.type);
   if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:provider.publicKey()};
   if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
   if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
   if(request.type!=='SUBMIT_TRANSACTION')throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
   assert(!state.settlementHash,'Existing settlement intent must be reconciled');
   assert.equal(request.accountToSign,provider.publicKey());assert.equal(request.networkPassphrase,manifest.networkPassphrase);
   const tx=TransactionBuilder.fromXDR(request.transactionXdr,manifest.networkPassphrase);
   assert.equal(tx.source,provider.publicKey());assert.equal(tx.operations.length,1);
   const op=tx.operations[0];assert.equal(op.type,'invokeHostFunction');assert.equal(op.func.type,'hostFunctionTypeInvokeContract');
   assert.equal(Address.fromScAddress(op.func.invokeContract.contractAddress).toString(),manifest.protocolId);
   assert.equal(op.func.invokeContract.functionName.toString(),'settle_job');
   const args=op.func.invokeContract.args.map(scValToNative);assert.equal(args[0],BigInt(jobId));assert.equal(args[1].length,256);assert.equal(args[2].length,8);
   state.settlementHash=Buffer.from(tx.hash()).toString('hex');save();tx.sign(provider);
   return {signedTransaction:tx.toXDR(),signerAddress:provider.publicKey()};
  });
  await context.addInitScript(address=>{window.freighter=true;sessionStorage.setItem('bs-wallet',address);window.addEventListener('message',event=>{const request=event.data;if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;Promise.resolve(window.__blindSignalProviderProofBridge(request)).then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin)).catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));});},provider.publicKey());
  await page.goto(`${origin}/jobs/${jobId}`,{waitUntil:'networkidle',timeout:90000});
  await expect(page.getByRole('heading',{name:'Prove and settle locally'})).toBeVisible({timeout:30000});
  await page.getByLabel('Encrypted snapshot backup').setInputFiles(backupPath);
  await page.getByLabel('Local backup passphrase').fill(password);
  await page.getByRole('button',{name:'Generate and verify proof'}).click();
  await expect(page.getByRole('button',{name:'Settle with verified proof'})).toBeVisible({timeout:180000});
  assert.deepEqual(artifactRequests,{wasm:1,zkey:1,vk:1},'Each pinned browser artifact must be fetched exactly once');
  await page.getByRole('button',{name:'Settle with verified proof'}).click();
  const dialog=page.getByRole('dialog',{name:'Settle with verified proof'});
  await expect(dialog.getByRole('button',{name:'Review in wallet & sign'})).toBeEnabled({timeout:90000});
  await dialog.getByRole('button',{name:'Review in wallet & sign'}).click();
  await expect(page.getByText('PROOF VERIFIED · SETTLEMENT CONFIRMED')).toBeVisible({timeout:120000});
  state.artifactRequests=artifactRequests;state.walletRequests=[...new Set(walletRequests)];state.pageErrors=pageErrors;save();
 }finally{await browser.close();}
}
if(!state.settlementHash)throw new Error('HOSTED_BROWSER_SETTLEMENT_NOT_SUBMITTED');
const settlement=await confirmed(state.settlementHash);
job=await buyerClient.getJob(BigInt(jobId));assert.equal(job.status,2);assert(job.proof_digest);
assert.deepEqual(state.artifactRequests,{wasm:1,zkey:1,vk:1});assert.deepEqual(state.pageErrors,[]);
if((await providerClient.getService(serviceId)).active)await mutate(providerClient,'set_service_active',{id:serviceId,active:false},'deactivationHash');
if(state.deactivationHash)await confirmed(state.deactivationHash);
assert.equal((await providerClient.getService(serviceId)).active,false);
const after=await balances(),before=state.balancesBefore;
assert.equal(BigInt(after.buyer)-BigInt(before.buyer),-5_000_000n);
assert.equal(BigInt(after.provider)-BigInt(before.provider),4_900_000n);
assert.equal(BigInt(after.treasury)-BigInt(before.treasury),100_000n);
assert.equal(BigInt(after.escrow),BigInt(before.escrow));
const proofResponse=await fetch(`https://blind-signal-api.vercel.app/v1/jobs/${jobId}/proof`,{signal:AbortSignal.timeout(30_000)});
assert.equal(proofResponse.status,200,'The hosted API must expose the actual public proof bundle');
const publicProof=(await proofResponse.json()).data;
assert.equal(publicProof.tx_hash,state.settlementHash);
const receipt=await buyerClient.verifyReceipt(BigInt(jobId),publicProof.bundle);
assert.equal(receipt.proofVerifiedOnChain,true);assert.equal(receipt.publicBundleVerified,true);
const horizon={};
for(const [label,hash] of Object.entries({snapshot:state.snapshotHash,activation:state.activationHash,funding:state.fundingHash,settlement:state.settlementHash,deactivation:state.deactivationHash})){
 if(!hash)continue;
 const response=await fetch(`https://horizon-testnet.stellar.org/transactions/${hash}`,{signal:AbortSignal.timeout(30_000)});
 assert.equal(response.status,200,`${label} transaction must resolve on Horizon`);
 const tx=await response.json();assert.equal(tx.successful,true);
 horizon[label]={ledger:tx.ledger,sourceAccount:tx.source_account};
}
const evidence={network:'Stellar Testnet',frontendDeployment:'dpl_F5Bjw2zDhRfu2gRQD43ojSgo982N',runId,serviceId:'7',snapshotVersion:'2',jobId,
 snapshotHash:state.snapshotHash,snapshotLedger:(await confirmed(state.snapshotHash)).ledger,activationHash:state.activationHash??null,
 fundingHash:state.fundingHash,fundingLedger:funding.ledger,settlementHash:state.settlementHash,settlementLedger:settlement.ledger,deactivationHash:state.deactivationHash??null,
 answer:job.answer,proofDigest:Buffer.from(job.proof_digest).toString('hex'),balancesBefore:before,balancesAfter:after,artifactRequests:state.artifactRequests,
 walletBridge:'ISOLATED_NODE_SIGNER_NOT_INSTALLED_FREIGHTER',walletRequestTypes:state.walletRequests,pageErrors:state.pageErrors,sourceData:'SYNTHETIC_PROVIDER_SELF_ATTESTED',serviceActiveAfter:false,
 publicProofBundleVerified:receipt.publicBundleVerified,proofVerifiedOnChain:receipt.proofVerifiedOnChain,horizon,passed:true};
json(`docs/evidence/ui/checked-artifact-live-${runId}.json`,evidence);
console.log(JSON.stringify(evidence));process.exit(0);
