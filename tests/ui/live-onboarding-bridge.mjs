import assert from 'node:assert/strict';
import {existsSync,readFileSync,openSync,writeSync,fsyncSync,closeSync,renameSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
import {TransactionBuilder} from '@stellar/stellar-sdk';
import {identity,horizon,USDC,json} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const origin='https://blind-signal.vercel.app';
const accountName=process.env.ONBOARDING_IDENTITY??'onboarding-check';
if(!/^[a-z-]+$/.test(accountName))throw new Error('INVALID_ONBOARDING_IDENTITY');
const account=identity(accountName);
const statePath=accountName==='onboarding-check'?'private/ui-onboarding-bridge-intent.json':`private/ui-onboarding-${accountName}-intent.json`;
const evidencePath=accountName==='onboarding-check'?'docs/evidence/ui/live-onboarding-bridge.json':`docs/evidence/ui/live-onboarding-${accountName}.json`;
const state=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')):{deploymentId:manifest.deploymentId,address:account.publicKey()};
assert.equal(state.deploymentId,manifest.deploymentId);assert.equal(state.address,account.publicKey());
function save(){const temp=`${statePath}.tmp`,fd=openSync(temp,'w',0o600);try{writeSync(fd,JSON.stringify(state));fsyncSync(fd);}finally{closeSync(fd);}renameSync(temp,statePath);}
async function status(){try{const a=await horizon.loadAccount(account.publicKey());return {exists:true,trustline:a.balances.some(b=>b.asset_code==='USDC'&&b.asset_issuer===USDC.getIssuer()),xlm:a.balances.find(b=>b.asset_type==='native')?.balance??'0',usdc:a.balances.find(b=>b.asset_code==='USDC'&&b.asset_issuer===USDC.getIssuer())?.balance??'0'};}catch(e){if(e.response?.status===404)return {exists:false,trustline:false,xlm:'0',usdc:'0'};throw e;}}
const before=await status();
if(!state.initialBefore&&!state.trustlineHash){state.initialBefore=before;save();}
if(state.trustlineHash){const tx=await horizon.transactions().transaction(state.trustlineHash).call();assert.equal(tx.successful,true,'prior trustline intent needs reconciliation');}
let after=await status();const requests=[],pageErrors=[];
const browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext({viewport:{width:390,height:844}});
 const page=await context.newPage();page.on('pageerror',error=>pageErrors.push(error.message));
 await page.exposeBinding('__blindSignalOnboardingBridge',async(_source,request)=>{
  requests.push(request.type);
  if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:account.publicKey()};
  if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
  if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
  if(request.type!=='SUBMIT_TRANSACTION')throw new Error(`UNEXPECTED_WALLET_REQUEST:${request.type}`);
  assert(!state.trustlineHash,'prior trustline hash must reconcile before a new signature');
  assert.equal(request.accountToSign,account.publicKey());assert.equal(request.networkPassphrase,manifest.networkPassphrase);
  const tx=TransactionBuilder.fromXDR(request.transactionXdr,manifest.networkPassphrase);
  assert.equal(tx.source,account.publicKey());assert.equal(tx.operations.length,1);
  const op=tx.operations[0];assert.equal(op.type,'changeTrust');assert.equal(op.line.getCode(),'USDC');assert.equal(op.line.getIssuer(),manifest.asset.issuer);
  state.trustlineHash=Buffer.from(tx.hash()).toString('hex');save();
  tx.sign(account);return {signedTransaction:tx.toXDR(),signerAddress:account.publicKey()};
 });
 await context.addInitScript(()=>{
  window.freighter=true;
  window.addEventListener('message',event=>{
   const request=event.data;if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
   Promise.resolve(window.__blindSignalOnboardingBridge(request))
    .then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin))
    .catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));
  });
 });
 await page.goto(`${origin}/onboarding`,{waitUntil:'networkidle',timeout:90000});
 await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
 await expect(page.getByRole('heading',{name:'Ready for your first signal'})).toBeVisible();
 if(!after.exists){
  await expect(page.getByText('Account not created')).toBeVisible();
  await page.getByRole('button',{name:'Request Testnet XLM'}).click();
  await expect(page.getByText('Account funded',{exact:true})).toBeVisible({timeout:90000});
  after=await status();assert(after.exists);
 }
 if(!after.trustline){
  await expect(page.getByText('Trustline required')).toBeVisible();
  await page.getByRole('button',{name:'Review & sign trustline'}).click();
  await expect(page.getByRole('button',{name:'Submit signed trustline on Testnet'})).toBeVisible({timeout:30000});
  await page.getByRole('button',{name:'Submit signed trustline on Testnet'}).click();
  await expect(page.getByText('Trustline confirmed',{exact:true})).toBeVisible({timeout:90000});
 }
 await expect(page.getByText('USDC trustline ready')).toBeVisible();
 await page.reload({waitUntil:'networkidle'});
 await expect(page.getByText('Trustline confirmed',{exact:true})).toBeVisible();
}finally{await browser.close();}
after=await status();assert(after.exists&&after.trustline);assert.equal(after.usdc,'0.0000000');assert.deepEqual(pageErrors,[]);
if(!state.initialWalletRequestTypes&&requests.includes('SUBMIT_TRANSACTION')){state.initialWalletRequestTypes=requests;save();}
const tx=state.trustlineHash?await horizon.transactions().transaction(state.trustlineHash).call():null;
if(tx)assert.equal(tx.successful,true);
const evidence={network:'Stellar Testnet',deploymentId:manifest.deploymentId,address:account.publicKey(),initialBefore:state.initialBefore??before,after,trustlineHash:state.trustlineHash??null,trustlineLedger:tx?.ledger_attr??null,asset:{code:'USDC',issuer:manifest.asset.issuer},walletBridge:'ISOLATED_NODE_SIGNER_NOT_INSTALLED_FREIGHTER',initialWalletRequestTypes:state.initialWalletRequestTypes??requests,pageErrors,confirmedAfterReload:true,passed:true};
json(evidencePath,evidence);console.log(JSON.stringify(evidence));
