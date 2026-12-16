import assert from 'node:assert/strict';
import {existsSync,readFileSync,openSync,writeSync,fsyncSync,closeSync,renameSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
import {Address,TransactionBuilder,scValToNative} from '@stellar/stellar-sdk';
import {identity,openPrivate,SAC,read,json} from '../../scripts/testnet-lib.mjs';
import {BlindSignalClient} from '../../packages/sdk/src/index.ts';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const origin='https://blind-signal.vercel.app',buyer=identity('buyer'),provider=identity('provider-browser');
const statePath='private/ui-browser-proof-intent.json',evidencePath='docs/evidence/ui/live-browser-proof.json';
const state=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')):{deploymentId:manifest.deploymentId,serviceId:'7',buyer:buyer.publicKey(),provider:provider.publicKey()};
assert.equal(state.deploymentId,manifest.deploymentId);assert.equal(state.serviceId,'7');assert.equal(state.buyer,buyer.publicKey());assert.equal(state.provider,provider.publicKey());
function save(){const temp=`${statePath}.tmp`,fd=openSync(temp,'w',0o600);try{writeSync(fd,JSON.stringify(state));fsyncSync(fd);}finally{closeSync(fd);}renameSync(temp,statePath);}
const signer=key=>({publicKey:key.publicKey(),networkPassphrase:manifest.networkPassphrase,signTransaction:async xdr=>{const tx=TransactionBuilder.fromXDR(xdr,manifest.networkPassphrase);tx.sign(key);return tx.toXDR();}});
const buyerClient=new BlindSignalClient(manifest,signer(buyer)),providerClient=new BlindSignalClient(manifest,signer(provider));await buyerClient.verifyDeployment();
async function balance(address){return BigInt(await read(identity('deployer'),SAC,'balance',[Address.fromString(address).toScVal()]));}
async function balances(){return {buyer:String(await balance(buyer.publicKey())),provider:String(await balance(provider.publicKey())),treasury:String(await balance(manifest.treasury)),protocol:String(await balance(manifest.protocolId))};}
async function confirmed(hash){const t=await buyerClient.server.getTransaction(hash);if(t.status!=='SUCCESS')throw new Error(`PRIOR_INTENT_REQUIRES_RECONCILIATION:${hash}:${t.status}`);return t;}
async function mutate(client,method,args,key){if(state[key])return confirmed(state[key]);const r=await client.mutate(method,args,hash=>{state[key]=hash;save();});if(r.status!=='SUCCESS')throw new Error(`PENDING_RECONCILE_BEFORE_RETRY:${r.hash}`);return confirmed(r.hash);}
if(!state.balancesBefore){state.balancesBefore=await balances();save();}
const before=state.balancesBefore;
const service=await providerClient.getService(7n);assert.equal(service.provider,provider.publicKey());assert.equal(service.latest,1n);
if(!service.active&&!state.activationHash)await mutate(providerClient,'set_service_active',{id:7n,active:true},'activationHash');
if(state.activationHash)await confirmed(state.activationHash);
if(!state.fundingHash){const quote=await buyerClient.quote(7n,500n);assert.equal(quote.price,5_000_000n);assert.equal(quote.snapshot_version,1n);const {expiresAt,fee,payout,asOfLedger,...terms}=quote;const r=await buyerClient.createDirectJob(terms,hash=>{state.fundingHash=hash;save();});if(r.status!=='SUCCESS')throw new Error(`FUNDING_PENDING:${r.hash}`);state.jobId=String(r.result);save();}
const funding=await confirmed(state.fundingHash),jobId=String(buyerClient.abi.spec.funcResToNative('create_direct_job',funding.returnValue));if(state.jobId)assert.equal(state.jobId,jobId);state.jobId=jobId;save();
let job=await buyerClient.getJob(BigInt(jobId));assert.equal(job.terms.provider,provider.publicKey());assert.equal(job.terms.service_id,7n);
const requests=[],pageErrors=[];
if(!state.settlementHash&&job.status===1){
 const browser=await chromium.launch({headless:true});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage();page.on('pageerror',e=>pageErrors.push(e.message));
  await page.exposeBinding('__blindSignalProviderProofBridge',async(_source,request)=>{
   requests.push(request.type);
   if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:provider.publicKey()};
   if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
   if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
   if(request.type!=='SUBMIT_TRANSACTION')throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
   assert(!state.settlementHash,'prior settlement intent requires reconciliation');assert.equal(request.accountToSign,provider.publicKey());assert.equal(request.networkPassphrase,manifest.networkPassphrase);
   const tx=TransactionBuilder.fromXDR(request.transactionXdr,manifest.networkPassphrase);assert.equal(tx.source,provider.publicKey());assert.equal(tx.operations.length,1);
   const op=tx.operations[0];assert.equal(op.type,'invokeHostFunction');assert.equal(op.func.type,'hostFunctionTypeInvokeContract');assert.equal(Address.fromScAddress(op.func.invokeContract.contractAddress).toString(),manifest.protocolId);assert.equal(op.func.invokeContract.functionName.toString(),'settle_job');
   const args=op.func.invokeContract.args.map(scValToNative);assert.equal(args[0],BigInt(jobId));assert.equal(args[1].length,256);assert.equal(args[2].length,8);
   state.settlementHash=Buffer.from(tx.hash()).toString('hex');save();tx.sign(provider);return {signedTransaction:tx.toXDR(),signerAddress:provider.publicKey()};
  });
  await context.addInitScript(address=>{window.freighter=true;sessionStorage.setItem('bs-wallet',address);window.addEventListener('message',event=>{const request=event.data;if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;Promise.resolve(window.__blindSignalProviderProofBridge(request)).then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin)).catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));});},provider.publicKey());
  await page.goto(`${origin}/jobs/${jobId}`,{waitUntil:'networkidle',timeout:90000});
  await expect(page.getByRole('heading',{name:'Prove and settle locally'})).toBeVisible({timeout:30000});
  await page.getByLabel('Encrypted snapshot backup').setInputFiles('private/provider-browser-snapshot-7-v1.encrypted.json');
  const secret=openPrivate('private/provider-browser-backup-7.enc.json');
  await page.getByLabel('Local backup passphrase').fill(secret.password);
  await page.getByRole('button',{name:'Generate and verify proof'}).click();
  await expect(page.getByRole('button',{name:'Settle with verified proof'})).toBeVisible({timeout:180000});
  await page.getByRole('button',{name:'Settle with verified proof'}).click();
  const dialog=page.getByRole('dialog',{name:'Settle with verified proof'});await expect(dialog.getByRole('button',{name:'Review in wallet & sign'})).toBeEnabled({timeout:90000});
  await dialog.getByRole('button',{name:'Review in wallet & sign'}).click();
  await expect(page.getByText('PROOF VERIFIED · SETTLEMENT CONFIRMED')).toBeVisible({timeout:120000});
  state.walletRequestTypes=[...new Set(requests)];state.browserPageErrors=pageErrors;save();
 }finally{await browser.close();}
}
if(!state.settlementHash)throw new Error('BROWSER_SETTLEMENT_NOT_SUBMITTED');const settlement=await confirmed(state.settlementHash);job=await buyerClient.getJob(BigInt(jobId));assert.equal(job.status,2);assert(job.proof_digest);
if(!state.deactivationHash){const current=await providerClient.getService(7n);if(current.active)await mutate(providerClient,'set_service_active',{id:7n,active:false},'deactivationHash');}
if(state.deactivationHash)await confirmed(state.deactivationHash);assert.equal((await providerClient.getService(7n)).active,false);
const after=await balances();assert.equal(BigInt(after.buyer),BigInt(before.buyer)-5_000_000n);assert.equal(BigInt(after.provider),BigInt(before.provider)+4_900_000n);assert.equal(BigInt(after.treasury),BigInt(before.treasury)+100_000n);assert.equal(BigInt(after.protocol),BigInt(before.protocol));
const evidence={network:'Stellar Testnet',deploymentId:manifest.deploymentId,serviceId:'7',jobId,fundingHash:state.fundingHash,fundingLedger:funding.ledger,settlementHash:state.settlementHash,settlementLedger:settlement.ledger,answer:job.answer,proofDigest:Buffer.from(job.proof_digest).toString('hex'),activationHash:state.activationHash,deactivationHash:state.deactivationHash,balancesBefore:before,balancesAfter:after,providerProving:'BROWSER_LOCAL_GROTH16_PINNED_ARTIFACTS',walletBridge:'ISOLATED_NODE_SIGNER_NOT_INSTALLED_FREIGHTER',walletRequestTypes:state.walletRequestTypes??requests,pageErrors:state.browserPageErrors??pageErrors,serviceActiveAfter:false,passed:true};
json(evidencePath,evidence);console.log(JSON.stringify(evidence));process.exit(0);
