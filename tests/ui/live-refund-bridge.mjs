import assert from 'node:assert/strict';
import {existsSync,readFileSync,openSync,writeSync,fsyncSync,closeSync,renameSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
import {Address,TransactionBuilder,scValToNative} from '@stellar/stellar-sdk';
import {identity,horizon,USDC,json} from '../../scripts/testnet-lib.mjs';
import {BlindSignalClient} from '../../packages/sdk/src/index.ts';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const origin='https://blind-signal.vercel.app',buyer=identity('buyer');
const chain=new BlindSignalClient(manifest);await chain.verifyDeployment();
const statePath='private/ui-refund-bridge-intent.json';
const evidencePath='docs/evidence/ui/live-refund-bridge.json';
const state=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')):{deploymentId:manifest.deploymentId,buyer:buyer.publicKey()};
const priorEvidence=existsSync(evidencePath)?JSON.parse(readFileSync(evidencePath,'utf8')):null;
assert.equal(state.deploymentId,manifest.deploymentId);assert.equal(state.buyer,buyer.publicKey());
function save(){const tmp=`${statePath}.tmp`,fd=openSync(tmp,'w',0o600);try{writeSync(fd,JSON.stringify(state));fsyncSync(fd);}finally{closeSync(fd);}renameSync(tmp,statePath);}
async function balance(){const a=await horizon.loadAccount(buyer.publicKey());const line=a.balances.find(b=>b.asset_code==='USDC'&&b.asset_issuer===USDC.getIssuer());assert(line);return BigInt(line.balance.replace('.',''));}
const countersBefore=await chain.getCounters();
if(!state.initialJobCount){state.initialJobCount=String(countersBefore.jobs);save();}
if(!state.beforeAtomic){state.beforeAtomic=String(await balance());save();}
if(state.fundingHash){
 const tx=await chain.server.getTransaction(state.fundingHash);
 if(tx.status!=='SUCCESS')throw new Error(`FUNDING_RECONCILIATION_REQUIRED:${state.fundingHash}:${tx.status}`);
 const id=String(chain.abi.spec.funcResToNative('create_direct_job',tx.returnValue));
 if(state.jobId&&state.jobId!==id)throw new Error('FUNDING_JOB_MISMATCH');state.jobId=id;save();
}
if(state.refundHash){const tx=await chain.server.getTransaction(state.refundHash);if(tx.status!=='SUCCESS')throw new Error(`REFUND_RECONCILIATION_REQUIRED:${state.refundHash}:${tx.status}`);}
let reloadWhileFunded=false;const pageErrors=[];const requests=[];
if(!state.refundHash){
 const expectedQuote=state.fundingHash?null:await chain.quote(3n,500n);
 const browser=await chromium.launch({headless:true});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const page=await context.newPage();page.on('pageerror',error=>pageErrors.push(error.message));
  await page.exposeBinding('__blindSignalRefundBridge',async(_source,request)=>{
   requests.push(request.type);
   if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:buyer.publicKey()};
   if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
   if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
   if(request.type!=='SUBMIT_TRANSACTION')throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
   assert.equal(request.accountToSign,buyer.publicKey());assert.equal(request.networkPassphrase,manifest.networkPassphrase);
   const tx=TransactionBuilder.fromXDR(request.transactionXdr,manifest.networkPassphrase);
   assert.equal(tx.source,buyer.publicKey());assert.equal(tx.operations.length,1);
   const op=tx.operations[0];assert.equal(op.type,'invokeHostFunction');assert.equal(op.func.type,'hostFunctionTypeInvokeContract');
   assert.equal(Address.fromScAddress(op.func.invokeContract.contractAddress).toString(),manifest.protocolId);
   const method=op.func.invokeContract.functionName.toString(),args=op.func.invokeContract.args.map(scValToNative);
   const hash=Buffer.from(tx.hash()).toString('hex');
   if(method==='create_direct_job'){
    assert(!state.fundingHash,'funding hash already persisted');assert.equal(args[0],buyer.publicKey());
    assert.equal(args[1].service_id,3n);assert.equal(args[1].threshold,500n);assert.equal(args[1].price,5_000_000n);
    assert.equal(args[1].snapshot_version,expectedQuote.snapshot_version);
    state.fundingHash=hash;
   }else if(method==='refund_job'){
    assert(state.jobId,'funding job ID unavailable');assert(!state.refundHash,'refund hash already persisted');
    assert.equal(args[0],BigInt(state.jobId));state.refundHash=hash;
   }else throw new Error(`METHOD_DENIED:${method}`);
   save();tx.sign(buyer);return {signedTransaction:tx.toXDR(),signerAddress:buyer.publicKey()};
  });
  await context.addInitScript(({address,restore})=>{
   window.freighter=true;
   if(restore)sessionStorage.setItem('bs-wallet',address);
   window.addEventListener('message',event=>{
    const request=event.data;if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
    Promise.resolve(window.__blindSignalRefundBridge(request))
     .then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin))
     .catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));
   });
  },{address:buyer.publicKey(),restore:!!state.fundingHash});
  if(!state.fundingHash){
   await page.goto(`${origin}/marketplace/3`,{waitUntil:'networkidle',timeout:90000});
   await page.getByRole('button',{name:'Review & purchase'}).click();
   await expect(page.locator('.wallet-chip')).toBeVisible({timeout:30000});
   await page.getByRole('button',{name:'Review & purchase'}).click();
   const review=page.getByRole('dialog',{name:'Review & purchase'});
   await expect(review.getByRole('button',{name:'Review in wallet & sign'})).toBeEnabled({timeout:45000});
   await review.getByRole('button',{name:'Review in wallet & sign'}).click();
   await expect(page).toHaveURL(/\/jobs\/\d+/,{timeout:120000});
   state.jobId=page.url().match(/\/jobs\/(\d+)/)?.[1];assert(state.jobId);save();
  }else await page.goto(`${origin}/jobs/${state.jobId}`,{waitUntil:'networkidle',timeout:90000});
  let job=await chain.getJob(BigInt(state.jobId));assert.equal(job.status,1);
  await page.reload({waitUntil:'networkidle'});
  await expect(page.getByRole('heading',{name:`Query #${state.jobId}`})).toBeVisible();
  await expect(page.getByText('The job and its immutable terms are recorded on-chain.')).toBeVisible();
  reloadWhileFunded=true;state.reloadWhileFunded=true;save();
  const refund=page.getByRole('button',{name:'Refund full escrow'});
  await expect(refund).toBeEnabled({timeout:120000});
  await refund.click();
  const dialog=page.getByRole('dialog',{name:'Refund full escrow'});
  await expect(dialog.getByRole('button',{name:'Review in wallet & sign'})).toBeEnabled({timeout:45000});
  await dialog.getByRole('button',{name:'Review in wallet & sign'}).click();
  await expect(page.getByText('Full escrow refunded to the original buyer wallet.')).toBeVisible({timeout:120000});
  assert(state.fundingHash);assert(state.refundHash);assert.deepEqual(pageErrors,[]);
  await context.close();
 }finally{await browser.close();}
}
const fundedTx=await chain.server.getTransaction(state.fundingHash),refundTx=await chain.server.getTransaction(state.refundHash);
assert.equal(fundedTx.status,'SUCCESS');assert.equal(refundTx.status,'SUCCESS');
function confirmedMethod(result){
 const tx=TransactionBuilder.fromXDR(result.envelopeXdr.toXDR('base64'),manifest.networkPassphrase);
 assert.equal(tx.source,buyer.publicKey());assert.equal(tx.operations.length,1);
 const op=tx.operations[0];assert.equal(op.type,'invokeHostFunction');assert.equal(op.func.type,'hostFunctionTypeInvokeContract');
 assert.equal(Address.fromScAddress(op.func.invokeContract.contractAddress).toString(),manifest.protocolId);
 return op.func.invokeContract.functionName.toString();
}
assert.equal(confirmedMethod(fundedTx),'create_direct_job');assert.equal(confirmedMethod(refundTx),'refund_job');
const job=await chain.getJob(BigInt(state.jobId));assert.equal(job.status,3);assert.equal(job.terms.buyer,buyer.publicKey());assert.equal(job.terms.service_id,3n);
const terminalBrowser=await chromium.launch({headless:true});let terminalPageVerified=false;const terminalPageErrors=[];
try{
 const page=await terminalBrowser.newPage({viewport:{width:390,height:844}});page.on('pageerror',error=>terminalPageErrors.push(error.message));
 await page.goto(`${origin}/jobs/${state.jobId}`,{waitUntil:'networkidle',timeout:90000});
 await expect(page.getByText('Full escrow refunded to the original buyer wallet.')).toBeVisible();
 await expect(page.getByRole('link',{name:new RegExp(state.refundHash.slice(0,7))})).toBeVisible();
 terminalPageVerified=terminalPageErrors.length===0;
}finally{await terminalBrowser.close();}
assert(terminalPageVerified);
const after=await balance();assert.equal(after,BigInt(state.beforeAtomic));
const countersAfter=await chain.getCounters();assert.equal(countersAfter.jobs,BigInt(state.initialJobCount)+1n);
const evidence={network:'Stellar Testnet',deploymentId:manifest.deploymentId,buyer:buyer.publicKey(),jobId:state.jobId,fundingHash:state.fundingHash,fundingLedger:fundedTx.ledger,refundHash:state.refundHash,refundLedger:refundTx.ledger,confirmedMethods:['create_direct_job','refund_job'],priceAtomic:'5000000',buyerBeforeAtomic:state.beforeAtomic,buyerAfterRefundAtomic:String(after),walletBridge:'ISOLATED_NODE_SIGNER_NOT_INSTALLED_FREIGHTER',reloadWhileFunded:reloadWhileFunded||!!state.reloadWhileFunded,terminalPageVerified,terminalPageErrors,jobCountBefore:state.initialJobCount,jobCountAfter:String(countersAfter.jobs),replayJobCountBefore:priorEvidence?String(countersBefore.jobs):null,replayJobCountAfter:priorEvidence?String(countersAfter.jobs):null,passed:true};
state.reloadWhileFunded=evidence.reloadWhileFunded;save();json(evidencePath,evidence);console.log(JSON.stringify(evidence));
