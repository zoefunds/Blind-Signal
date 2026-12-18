import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {chromium,expect} from '@playwright/test';
import {identity,horizon,USDC} from '../../scripts/testnet-lib.mjs';
import {BlindSignalClient} from '../../packages/sdk/src/index.ts';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const run=promisify(execFile);
const origin='https://blind-signal.vercel.app';
const provider=identity('provider'),buyer=identity('buyer');
const chain=new BlindSignalClient(manifest);
const statePath='private/provider-inbox-live-2026-12-18.json';
const evidencePath='docs/evidence/ui/provider-inbox-live-2026-12-18.json';
const state=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')):{deploymentId:manifest.deploymentId,fundingIntent:'provider-inbox-fund-20261218',refundIntent:'provider-inbox-refund-20261218'};
assert.equal(state.deploymentId,manifest.deploymentId);
function save(){const next=`${statePath}.tmp`;writeFileSync(next,JSON.stringify(state),{mode:0o600});renameSync(next,statePath);}
async function cli(...args){const {stdout}=await run('node',['--import=tsx','apps/cli/src/index.ts',...args,'--json'],{timeout:120000,maxBuffer:1024*1024});return JSON.parse(stdout.trim().split('\n').at(-1));}
async function balance(){const account=await horizon.loadAccount(buyer.publicKey());const line=account.balances.find(item=>item.asset_code==='USDC'&&item.asset_issuer===USDC.getIssuer());assert(line);return BigInt(line.balance.replace('.',''));}
async function observe(page,hash){const response=await page.request.post(`${origin}/api/v1/transactions/observe`,{data:{hash}});assert.equal(response.status(),200);const body=await response.json();assert.equal(body.status,'SUCCESS');return body;}
async function verifyOfficialEffects(){
 const funding=(await horizon.effects().forTransaction(state.fundingHash).call()).records.filter(item=>item.asset_code==='USDC'&&item.asset_issuer===USDC.getIssuer());
 const refund=(await horizon.effects().forTransaction(state.refundHash).call()).records.filter(item=>item.asset_code==='USDC'&&item.asset_issuer===USDC.getIssuer());
 assert(funding.some(item=>item.type==='account_debited'&&item.account===buyer.publicKey()&&item.amount==='0.5000000'));
 assert(funding.some(item=>item.type==='contract_credited'&&item.amount==='0.5000000'));
 assert(refund.some(item=>item.type==='contract_debited'&&item.amount==='0.5000000'));
 assert(refund.some(item=>item.type==='account_credited'&&item.account===buyer.publicKey()&&item.amount==='0.5000000'));
 return {issuer:USDC.getIssuer(),buyerDebit:'0.5000000',contractCredit:'0.5000000',contractDebit:'0.5000000',originalBuyerCredit:'0.5000000'};
}
if(state.refundHash&&existsSync(evidencePath)){
 const prior=JSON.parse(readFileSync(evidencePath,'utf8'));
 assert.equal((await chain.server.getTransaction(state.fundingHash)).status,'SUCCESS');
 assert.equal((await chain.server.getTransaction(state.refundHash)).status,'SUCCESS');
 assert.equal((await chain.getJob(BigInt(state.jobId))).status,3);
 assert.equal(await balance(),BigInt(state.beforeAtomic));
 const evidence={...prior,horizonOfficialAssetEffects:await verifyOfficialEffects(),replayVerifiedAtUtc:new Date().toISOString(),replaySentTransactions:0};
 writeFileSync(evidencePath,JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));process.exit(0);
}
const browser=await chromium.launch({headless:true});
const pageErrors=[],walletRequests=[];
let browserResult=null;
let browserError=null;
try{
 const context=await browser.newContext({viewport:{width:390,height:844}});
 const page=await context.newPage();page.on('pageerror',error=>pageErrors.push(error.message));
 await page.exposeBinding('__providerInboxWallet',async(_source,request)=>{
  walletRequests.push(request.type);
  if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:provider.publicKey()};
  if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
  if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
  if(request.type==='SUBMIT_BLOB'){
   assert.equal(request.accountToSign,provider.publicKey());assert.equal(request.networkPassphrase,manifest.networkPassphrase);
   const digest=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(request.blob)])).digest();
   return {signedBlob:Buffer.from(provider.sign(digest)).toString('base64'),signerAddress:provider.publicKey()};
  }
  throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
 });
 await context.addInitScript(()=>{window.freighter=true;window.addEventListener('message',event=>{const request=event.data;if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;Promise.resolve(window.__providerInboxWallet(request)).then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin)).catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));});});
 await page.goto(`${origin}/provider/inbox`,{waitUntil:'networkidle',timeout:90000});
 await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
 await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).click();
 await expect(page.getByText('No funded provider jobs')).toBeVisible({timeout:30000});
 const inboxUrl=`${origin}/api/v1/providers/${provider.publicKey()}/inbox?limit=24&cursor=0`;
 const empty=await page.request.get(inboxUrl);assert.equal(empty.status(),200);assert.equal((await empty.json()).data.length,0);
 assert.equal((await page.request.get(`${origin}/api/v1/providers/${buyer.publicKey()}/inbox`)).status(),403);
 if(!state.fundingHash){
  state.beforeAtomic=String(await balance());save();
  const purchase=await cli('purchase','--service','3','--threshold','500','--wallet','buyer','--intent',state.fundingIntent,'--yes');
  assert.equal(purchase.status,'SUCCESS');state.fundingHash=purchase.hash;state.jobId=String(purchase.jobId);state.fundingLedger=purchase.ledger;save();
 }
 const funding=await chain.server.getTransaction(state.fundingHash);assert.equal(funding.status,'SUCCESS');
 const job=await chain.getJob(BigInt(state.jobId));assert.equal(job.status,1);assert.equal(job.terms.service_id,3n);assert.equal(job.terms.provider,provider.publicKey());
 await observe(page,state.fundingHash);
 await expect.poll(async()=>{const response=await page.request.get(inboxUrl);const body=await response.json();return body.data.find(item=>item.job.terms.id===state.jobId)?.job.terms.id??null;},{timeout:30000}).toBe(state.jobId);
 await page.reload({waitUntil:'networkidle'});
 const card=page.locator('.panel').filter({hasText:`Query #${state.jobId}`});
 await expect(card).toBeVisible();
 await expect(card.getByText(`v${job.terms.snapshot.data.version}`)).toBeVisible();
 await expect(card.getByText('Proof deadline')).toBeVisible();
 await expect(card.getByText('No provider proof report is available. On-chain job state remains authoritative.')).toBeVisible();
 const link=card.getByRole('link',{name:/Open job & prove locally|Review job state/});
 assert.equal(await link.getAttribute('href'),`/jobs/${state.jobId}`);
 browserResult={emptyState:true,foreignProviderDenied:true,fundedJobVisible:true,snapshotVersion:String(job.terms.snapshot.data.version),deadlineVisible:true,providerTelemetryTruthful:true,localProvingLink:`/jobs/${state.jobId}`,documentOverflow:await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)};
 assert.equal(browserResult.documentOverflow,false);
 await context.close();
}catch(error){browserError=error;}finally{await browser.close();}
if(!state.fundingHash){
 const intentPath=`private/cli-intents/${state.fundingIntent}.json`;
 if(existsSync(intentPath)){
  const intent=JSON.parse(readFileSync(intentPath,'utf8'));
  if(intent.hash){
   const transaction=await chain.server.getTransaction(intent.hash);
   if(transaction.status==='SUCCESS'){
    state.fundingHash=intent.hash;state.fundingLedger=transaction.ledger;
    state.jobId=String(chain.abi.spec.funcResToNative('create_direct_job',transaction.returnValue));save();
   }
  }
 }
}
if(state.fundingHash&&!state.refundHash){
 const job=await chain.getJob(BigInt(state.jobId));
 if(job.status===1){
  const waitDeadline=Date.now()+180000;
  while((await chain.ledger()).timestamp<job.terms.expires_at){if(Date.now()>waitDeadline)throw new Error(`REFUND_LEDGER_WAIT_EXCEEDED:${state.fundingHash}`);await new Promise(resolve=>setTimeout(resolve,3000));}
  try{
   const refund=await cli('refund','--job',state.jobId,'--wallet','buyer','--intent',state.refundIntent,'--yes');
   assert.equal(refund.status,'SUCCESS');state.refundHash=refund.hash;state.refundLedger=refund.ledger;save();
  }catch(error){
   const intentPath=`private/cli-intents/${state.refundIntent}.json`;
   if(!existsSync(intentPath))throw error;
   const intent=JSON.parse(readFileSync(intentPath,'utf8'));
   if(!intent.hash)throw error;
   const transaction=await chain.server.getTransaction(intent.hash);
   if(transaction.status!=='SUCCESS')throw new Error(`REFUND_RECONCILIATION_REQUIRED:${intent.hash}:${transaction.status}`);
   state.refundHash=intent.hash;state.refundLedger=transaction.ledger;save();
  }
 }
}
if(browserError)throw browserError;
assert(state.fundingHash&&state.refundHash);
const terminal=await chain.getJob(BigInt(state.jobId));assert.equal(terminal.status,3);
const afterAtomic=await balance();assert.equal(afterAtomic,BigInt(state.beforeAtomic));
assert.deepEqual(pageErrors,[]);assert(!walletRequests.includes('SUBMIT_TRANSACTION'));
const evidence={observedAtUtc:new Date().toISOString(),network:'Stellar Testnet',deploymentId:manifest.deploymentId,provider:provider.publicKey(),buyer:buyer.publicKey(),jobId:state.jobId,serviceId:'3',fundingHash:state.fundingHash,fundingLedger:state.fundingLedger,refundHash:state.refundHash,refundLedger:state.refundLedger,priceAtomic:'5000000',buyerBeforeAtomic:state.beforeAtomic,buyerAfterRefundAtomic:String(afterAtomic),horizonOfficialAssetEffects:await verifyOfficialEffects(),browser:browserResult,walletBridge:'ISOLATED_NODE_MESSAGE_SIGNER_NO_TRANSACTION',pageErrors,transactionSigningRequests:0,limits:'Provider inbox used a real funded timeout-service job, then returned escrow to the original buyer. Installed Varial provider approval was not tested.',passed:true};
writeFileSync(evidencePath,JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));
