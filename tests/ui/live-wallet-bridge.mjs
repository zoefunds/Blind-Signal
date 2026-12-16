import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,openSync,writeSync,fsyncSync,closeSync,renameSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
import {Address,TransactionBuilder,scValToNative} from '@stellar/stellar-sdk';
import {identity,json} from '../../scripts/testnet-lib.mjs';
import {BlindSignalClient} from '../../packages/sdk/src/index.ts';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const origin='https://blind-signal.vercel.app';
const buyer=identity('buyer');
const chain=new BlindSignalClient(manifest);
await chain.verifyDeployment();
const statePath='private/ui-live-wallet-intent.json';
const evidencePath='docs/evidence/ui/live-wallet-bridge.json';
const saved=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')):null;
const expectedQuote=saved?null:await chain.quote(1n,1000n);
const priorEvidence=existsSync(evidencePath)?JSON.parse(readFileSync(evidencePath,'utf8')):null;
const countersBefore=await chain.getCounters();
const requests=[];let signedHash=saved?.hash??null;let uiJobId=null;const pageErrors=[];
function persist(value){const tmp=`${statePath}.tmp`,fd=openSync(tmp,'w',0o600);try{writeSync(fd,JSON.stringify(value));fsyncSync(fd);}finally{closeSync(fd);}renameSync(tmp,statePath);}
async function handle(request){
 requests.push(request.type);
 if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:buyer.publicKey()};
 if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
 if(request.type==='REQUEST_ALLOWED_STATUS')return {isAllowed:true};
 if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
 if(request.type==='SUBMIT_BLOB'){
  assert.equal(request.accountToSign,buyer.publicKey());assert.equal(request.networkPassphrase,manifest.networkPassphrase);
  const digest=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(request.blob)])).digest();
  return {signedBlob:Buffer.from(buyer.sign(digest)).toString('base64'),signerAddress:buyer.publicKey()};
 }
 if(request.type==='SUBMIT_TRANSACTION'){
  assert(!existsSync(statePath),'existing signed intent must reconcile before another signing request');
  assert.equal(request.accountToSign,buyer.publicKey());assert.equal(request.networkPassphrase,manifest.networkPassphrase);
  const tx=TransactionBuilder.fromXDR(request.transactionXdr,manifest.networkPassphrase);
  assert.equal(tx.source,buyer.publicKey());assert.equal(tx.operations.length,1);
  const op=tx.operations[0];assert.equal(op.type,'invokeHostFunction');
  assert.equal(op.func.type,'hostFunctionTypeInvokeContract');
  assert.equal(Address.fromScAddress(op.func.invokeContract.contractAddress).toString(),manifest.protocolId);
  assert.equal(op.func.invokeContract.functionName.toString(),'create_direct_job');
  const [address,quote]=op.func.invokeContract.args.map(scValToNative);
  assert.equal(address,buyer.publicKey());assert.equal(quote.service_id,1n);assert.equal(quote.threshold,1000n);
  assert.equal(quote.price,5_000_000n);assert.equal(quote.snapshot_version,expectedQuote.snapshot_version);
  signedHash=Buffer.from(tx.hash()).toString('hex');
  persist({deploymentId:manifest.deploymentId,hash:signedHash,buyer:buyer.publicKey(),serviceId:'1',threshold:'1000',priceAtomic:'5000000'});
  tx.sign(buyer);
  return {signedTransaction:tx.toXDR(),signerAddress:buyer.publicKey()};
 }
 throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
}

if(saved){
 assert.equal(saved.deploymentId,manifest.deploymentId);assert.equal(saved.buyer,buyer.publicKey());
 const tx=await chain.server.getTransaction(saved.hash);
 if(tx.status!=='SUCCESS')throw new Error(`PRIOR_UI_INTENT_REQUIRES_RECONCILIATION:${saved.hash}:${tx.status}`);
 uiJobId=String(chain.abi.spec.funcResToNative('create_direct_job',tx.returnValue));
}else{
 const browser=await chromium.launch({headless:true});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const page=await context.newPage();page.on('pageerror',error=>pageErrors.push(error.message));
  await page.exposeBinding('__blindSignalWalletBridge',async(_source,request)=>handle(request));
  await context.addInitScript(()=>{
   window.freighter=true;
   window.addEventListener('message',event=>{
    const request=event.data;
    if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
    Promise.resolve(window.__blindSignalWalletBridge(request))
     .then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin))
     .catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));
   });
  });
  await page.goto(`${origin}/settings`,{waitUntil:'networkidle',timeout:90000});
  await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
  await expect(page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'})).toBeVisible();
  await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).click();
  await expect(page.getByText('Accessibility & display')).toBeVisible({timeout:30000});
  await page.goto(`${origin}/marketplace/1`,{waitUntil:'networkidle',timeout:90000});
  await page.getByRole('button',{name:'1,000 units',exact:true}).click();
  await page.getByRole('button',{name:'Review & purchase'}).click();
  const dialog=page.getByRole('dialog',{name:'Review & purchase'});
  await expect(dialog.getByRole('button',{name:'Review in wallet & sign'})).toBeEnabled({timeout:45000});
  await dialog.getByRole('button',{name:'Review in wallet & sign'}).click();
  await expect(page).toHaveURL(/\/jobs\/\d+/,{timeout:120000});
  uiJobId=page.url().match(/\/jobs\/(\d+)/)?.[1]??null;
  assert(uiJobId);assert(signedHash);assert(requests.includes('SUBMIT_BLOB'));assert(requests.includes('SUBMIT_TRANSACTION'));
  assert.deepEqual(pageErrors,[]);
  await context.close();
 }finally{await browser.close();}
}
const tx=await chain.server.getTransaction(signedHash);assert.equal(tx.status,'SUCCESS');
let job=await chain.getJob(BigInt(uiJobId));assert.equal(job.terms.buyer,buyer.publicKey());assert.equal(job.terms.service_id,1n);assert.equal(job.terms.threshold,1000n);assert.equal(job.terms.price,5_000_000n);
for(let attempt=0;attempt<120&&job.status===1;attempt++){
 await new Promise(resolve=>setTimeout(resolve,3000));job=await chain.getJob(BigInt(uiJobId));
}
assert.equal(job.status,2,'hosted provider did not settle the UI-funded job');
assert.equal(job.answer,false);assert(job.proof_digest);
let receipt;
for(let attempt=0;attempt<40;attempt++){
 const response=await fetch(`https://blind-signal-api.vercel.app/v1/jobs/${uiJobId}/receipt`,{signal:AbortSignal.timeout(15000)});
 if(response.ok){receipt=await response.json();if(receipt.data?.transactions?.some(row=>row.data?.data?.kind==='settled'))break;}
 await new Promise(resolve=>setTimeout(resolve,3000));
}
const settlement=receipt?.data?.transactions?.find(row=>row.data?.data?.kind==='settled');
assert(settlement?.tx_hash,'settlement transaction unavailable');
const settlementTx=await chain.server.getTransaction(settlement.tx_hash);assert.equal(settlementTx.status,'SUCCESS');
const verifierBrowser=await chromium.launch({headless:true});const receiptErrors=[];
try{
 const page=await verifierBrowser.newPage({viewport:{width:390,height:844}});
 page.on('pageerror',error=>receiptErrors.push(error.message));
 await page.goto(`${origin}/receipts/${uiJobId}`,{waitUntil:'networkidle',timeout:90000});
 await page.getByRole('button',{name:'Independently verify public proof'}).click();
 await page.getByText('Confirmed job state records atomic settlement').waitFor({timeout:90000});
}finally{await verifierBrowser.close();}
assert.deepEqual(receiptErrors,[]);
const countersAfter=await chain.getCounters();assert.equal(countersAfter.jobs,saved?countersBefore.jobs:countersBefore.jobs+1n);
if(saved&&priorEvidence){assert.equal(saved.hash,priorEvidence.fundingHash);assert.equal(uiJobId,priorEvidence.jobId);}
const evidence={network:'Stellar Testnet',deploymentId:manifest.deploymentId,buyer:buyer.publicKey(),jobId:uiJobId,fundingHash:signedHash,fundingLedger:tx.ledger,settlementHash:settlement.tx_hash,settlementLedger:settlementTx.ledger,answer:job.answer,proofDigest:Buffer.from(job.proof_digest).toString('hex'),priceAtomic:'5000000',threshold:'1000',walletBridge:'ISOLATED_NODE_SIGNER_NOT_INSTALLED_FREIGHTER',authenticatedInBrowser:priorEvidence?.authenticatedInBrowser??!saved,uiPurchaseConfirmed:priorEvidence?.uiPurchaseConfirmed??!saved,walletRequestTypes:priorEvidence?.walletRequestTypes??requests,pageErrors:priorEvidence?.pageErrors??pageErrors,browserIndependentVerification:true,receiptPageErrors:receiptErrors,jobCountBefore:priorEvidence?.jobCountBefore??String(countersBefore.jobs),jobCountAfter:priorEvidence?.jobCountAfter??String(countersAfter.jobs),replayJobCountBefore:saved?String(countersBefore.jobs):null,replayJobCountAfter:saved?String(countersAfter.jobs):null,sameFundingHashOnReplay:!!saved,passed:true};
json(evidencePath,evidence);console.log(JSON.stringify(evidence));
