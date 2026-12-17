import assert from 'node:assert/strict';
import {existsSync,readFileSync,openSync,writeSync,fsyncSync,closeSync,renameSync} from 'node:fs';
import {Account,Asset,Horizon,Keypair,Operation,TransactionBuilder} from '@stellar/stellar-sdk';
import {chromium,expect} from '@playwright/test';
import manifest from '../../deployments/testnet.json' with {type:'json'};
import {sequenceConsumed,verifiedTrustlineEnvelope} from '../../apps/web/lib/trustline-intent.ts';

const origin='https://blind-signal.vercel.app';
const statePath='private/ui-trustline-bad-sequence-intent.json';
const evidencePath='docs/evidence/ui/live-trustline-bad-sequence-2026-12-17.json';
const horizon=new Horizon.Server(manifest.horizonUrl);
let state;
function save(){const temp=`${statePath}.tmp`,fd=openSync(temp,'w',0o600);try{writeSync(fd,JSON.stringify(state));fsyncSync(fd);}finally{closeSync(fd);}renameSync(temp,statePath);}
if(existsSync(statePath))state=JSON.parse(readFileSync(statePath,'utf8'));
else{
  const signer=Keypair.random();
  const tx=new TransactionBuilder(new Account(signer.publicKey(),'0'),{fee:'1000',networkPassphrase:manifest.networkPassphrase})
    .addOperation(Operation.changeTrust({asset:new Asset('USDC',manifest.asset.issuer)}))
    .setTimeout(3600).build();
  tx.sign(signer);
  state={deploymentId:manifest.deploymentId,address:signer.publicKey(),hash:Buffer.from(tx.hash()).toString('hex'),signedXdr:tx.toXDR()};
  save();
}
assert.equal(state.deploymentId,manifest.deploymentId);
const signed=verifiedTrustlineEnvelope(state.signedXdr,state.hash,state.address);
async function account(){try{return await horizon.loadAccount(state.address);}catch(e){if(e.response?.status===404)return null;throw e;}}
async function lookup(){try{return await horizon.transactions().transaction(state.hash).call();}catch(e){if(e.response?.status===404||e.message==='Not Found')return null;throw e;}}
let current=await account();
if(!current){
  const response=await fetch(`https://friendbot.stellar.org/?addr=${state.address}`,{signal:AbortSignal.timeout(60000)});
  assert(response.ok,`Friendbot ${response.status}`);
  state.friendbotHash=(await response.json()).hash;save();
  current=await account();
}
assert(current&&sequenceConsumed(current.sequence,signed.sequence),'Friendbot must advance the account past the intentionally stale sequence');
assert(!current.balances.some(balance=>balance.asset_code==='USDC'&&balance.asset_issuer===manifest.asset.issuer));
assert.equal(await lookup(),null,'the saved hash must be absent before the failed submission');
if(existsSync(evidencePath)){
  const prior=JSON.parse(readFileSync(evidencePath,'utf8'));
  assert.equal(prior.hash,state.hash);
  console.log(JSON.stringify({replayConfirmed:true,replaySubmitted:false,hash:state.hash,passed:true}));
  process.exit(0);
}
const browser=await chromium.launch({headless:true});
let posts=0,postedIdentical=false,postResult=null,lookups=0;
const pageErrors=[];
try{
  const context=await browser.newContext({viewport:{width:390,height:844}});
  await context.addInitScript(({address,hash,signedXdr,passphrase})=>{
    sessionStorage.setItem('bs-wallet',address);
    if(!sessionStorage.getItem('bs-bad-sequence-seeded')){
      localStorage.setItem(`bs-trustline:${address}`,JSON.stringify({hash,signedXdr}));
      sessionStorage.setItem('bs-bad-sequence-seeded','1');
    }
    window.freighter=true;
    window.__walletRequests=[];
    window.addEventListener('message',event=>{
      const request=event.data;
      if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
      window.__walletRequests.push(request.type);
      let response={};
      if(request.type==='REQUEST_PUBLIC_KEY')response={publicKey:address};
      else if(request.type==='REQUEST_NETWORK_DETAILS')response={networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:passphrase}};
      window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin);
    });
  },{address:state.address,hash:state.hash,signedXdr:state.signedXdr,passphrase:manifest.networkPassphrase});
  const page=await context.newPage();
  page.on('pageerror',error=>pageErrors.push(error.message));
  page.on('request',request=>{
    if(request.url()===`${manifest.horizonUrl}/transactions/${state.hash}`&&request.method()==='GET')lookups++;
    if(request.url()===`${manifest.horizonUrl}/transactions`&&request.method()==='POST'){
      posts++;
      postedIdentical=new URLSearchParams(request.postData()??'').get('tx')===state.signedXdr;
    }
  });
  page.on('response',response=>{
    if(response.url()===`${manifest.horizonUrl}/transactions`&&response.request().method()==='POST')
      void response.json().then(body=>{postResult={status:response.status(),code:body.extras?.result_codes?.transaction??null};});
  });
  await page.goto(`${origin}/onboarding`,{waitUntil:'networkidle',timeout:90000});
  await page.getByRole('button',{name:'Reconcile transaction'}).click();
  await expect(page.getByRole('button',{name:'Resubmit identical signed transaction'})).toBeVisible({timeout:30000});
  assert.equal(posts,0);
  await page.getByRole('button',{name:'Resubmit identical signed transaction'}).click();
  await expect(page.locator('#main-content [role="alert"]')).toContainText('account sequence has advanced past it',{timeout:30000});
  await expect.poll(()=>page.evaluate(address=>localStorage.getItem(`bs-trustline:${address}`),state.address)).toBe(null);
  await expect(page.locator('#main-content button').filter({hasText:'Review & sign trustline'})).toBeVisible();
  await expect.poll(()=>postResult?.code).toBe('tx_bad_seq');
  assert.equal(posts,1);
  assert(postedIdentical);
  assert(lookups>=3,'hash must be rechecked after definitive submission rejection');
  assert.equal(await page.evaluate(address=>localStorage.getItem(`bs-trustline:${address}`),state.address),null);
  assert(!(await page.evaluate(()=>window.__walletRequests)).includes('SUBMIT_TRANSACTION'));
  await page.reload({waitUntil:'networkidle'});
  await expect(page.locator('#main-content button').filter({hasText:'Review & sign trustline'})).toBeVisible();
  assert.equal(posts,1,'reload cannot repeat a rejected transaction');
  assert.deepEqual(pageErrors,[]);
  await context.close();
}finally{await browser.close();}
assert.equal(await lookup(),null);
const after=await account();
assert(after&&!after.balances.some(balance=>balance.asset_code==='USDC'&&balance.asset_issuer===manifest.asset.issuer));
const evidence={network:'Stellar Testnet',frontend:origin,deploymentId:manifest.deploymentId,address:state.address,hash:state.hash,friendbotHash:state.friendbotHash??null,signedSequence:signed.sequence,accountSequence:after.sequence,initialHashStatus:'NOT_FOUND',postStatus:postResult.status,postResultCode:postResult.code,finalHashStatus:'NOT_FOUND',officialUsdcTrustline:false,hostedBrowserHashLookups:lookups,hostedBrowserRealPosts:posts,postedXdrIdenticalToSaved:postedIdentical,newWalletSignatureRequests:0,hashClearedAfterAuthoritativeSequenceCheck:true,reloadSentNoTransaction:true,pageErrors,passed:true};
const temp=`${evidencePath}.tmp`,fd=openSync(temp,'w',0o600);try{writeSync(fd,JSON.stringify(evidence,null,2));fsyncSync(fd);}finally{closeSync(fd);}renameSync(temp,evidencePath);
console.log(JSON.stringify(evidence,null,2));
