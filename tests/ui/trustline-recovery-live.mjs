import assert from 'node:assert/strict';
import {existsSync,readFileSync,openSync,writeSync,fsyncSync,closeSync,renameSync} from 'node:fs';
import {Asset,Horizon,Keypair,Operation,TransactionBuilder} from '@stellar/stellar-sdk';
import {chromium,expect} from '@playwright/test';
import manifest from '../../deployments/testnet.json' with {type:'json'};
import {verifiedTrustlineEnvelope} from '../../apps/web/lib/trustline-intent.ts';

const origin='https://blind-signal.vercel.app';
const statePath='private/ui-trustline-recovery-live-v2-intent.json';
const evidencePath='docs/evidence/ui/live-trustline-recovery-2026-12-17.json';
const horizon=new Horizon.Server(manifest.horizonUrl);
let state;
if(existsSync(statePath))state=JSON.parse(readFileSync(statePath,'utf8'));
else{
  const signer=Keypair.random();
  const response=await fetch(`https://friendbot.stellar.org/?addr=${signer.publicKey()}`,{signal:AbortSignal.timeout(60000)});
  assert(response.ok,`Friendbot ${response.status}`);
  const friendbot=await response.json();
  const fundedAccount=await horizon.loadAccount(signer.publicKey());
  const tx=new TransactionBuilder(fundedAccount,{fee:'1000',networkPassphrase:manifest.networkPassphrase})
    .addOperation(Operation.changeTrust({asset:new Asset('USDC',manifest.asset.issuer)}))
    .setTimeout(3600).build();
  tx.sign(signer);
  state={deploymentId:manifest.deploymentId,address:signer.publicKey(),friendbotHash:friendbot.hash,hash:Buffer.from(tx.hash()).toString('hex'),signedXdr:tx.toXDR()};
  save();
}
function save(){const temp=`${statePath}.tmp`,fd=openSync(temp,'w',0o600);try{writeSync(fd,JSON.stringify(state));fsyncSync(fd);}finally{closeSync(fd);}renameSync(temp,statePath);}
assert.equal(state.deploymentId,manifest.deploymentId);
verifiedTrustlineEnvelope(state.signedXdr,state.hash,state.address);
async function lookup(){try{return await horizon.transactions().transaction(state.hash).call();}catch(e){if(e.response?.status===404||e.message==='Not Found')return null;throw e;}}
async function account(){try{return await horizon.loadAccount(state.address);}catch(e){if(e.response?.status===404)return null;throw e;}}
let funded=await account();
if(!funded){
  const response=await fetch(`https://friendbot.stellar.org/?addr=${state.address}`,{signal:AbortSignal.timeout(60000)});
  assert(response.ok,`Friendbot ${response.status}`);
  const result=await response.json();
  state.friendbotHash=result.hash;
  save();
  funded=await account();
}
assert(funded,'Friendbot did not create the Testnet account');
let confirmed=await lookup();
const initialHashStatus=confirmed?'CONFIRMED':'NOT_FOUND';
let posts=0,lookups=0;
const pageErrors=[];
if(!confirmed){
  const browser=await chromium.launch({headless:true});
  try{
    const context=await browser.newContext({viewport:{width:390,height:844}});
    await context.addInitScript(({address,hash,signedXdr,passphrase})=>{
      sessionStorage.setItem('bs-wallet',address);
      localStorage.setItem(`bs-trustline:${address}`,JSON.stringify({hash,signedXdr}));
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
    await page.route('https://horizon-testnet.stellar.org/transactions**',async route=>{
      const request=route.request();
      if(request.method()==='GET'&&request.url().endsWith(state.hash))lookups++;
      if(request.method()==='POST'){
        posts++;
        const sent=new URLSearchParams(request.postData()??'').get('tx');
        assert.equal(sent,state.signedXdr,'browser must send the saved signed XDR verbatim');
        assert.equal(posts,1,'one real submission only');
      }
      await route.continue();
    });
    await page.goto(`${origin}/onboarding`,{waitUntil:'networkidle',timeout:90000});
    await expect(page.getByRole('button',{name:'Reconcile transaction'})).toBeVisible();
    await page.getByRole('button',{name:'Reconcile transaction'}).click();
    await expect(page.getByRole('button',{name:'Resubmit identical signed transaction'})).toBeVisible({timeout:30000});
    assert.equal(posts,0,'reconciliation must be read-only');
    await page.getByRole('button',{name:'Resubmit identical signed transaction'}).click();
    await expect(page.getByText('Trustline confirmed',{exact:true})).toBeVisible({timeout:90000});
    assert.equal(await page.evaluate(address=>localStorage.getItem(`bs-trustline:${address}`),state.address),null);
    const walletRequests=await page.evaluate(()=>window.__walletRequests);
    assert(!walletRequests.includes('SUBMIT_TRANSACTION'),'same-envelope recovery must not request another signature');
    assert.deepEqual(pageErrors,[]);
    await context.close();
  }finally{await browser.close();}
  confirmed=await lookup();
}
assert(confirmed?.successful,'saved trustline transaction must be successful on Testnet');
const finalAccount=await account();
const line=finalAccount?.balances.find(balance=>balance.asset_code==='USDC'&&balance.asset_issuer===manifest.asset.issuer);
assert(line,'official Circle Testnet USDC trustline missing');
assert.equal(line.balance,'0.0000000');
const evidence={network:'Stellar Testnet',frontend:origin,deploymentId:manifest.deploymentId,address:state.address,asset:{code:'USDC',issuer:manifest.asset.issuer},initialHashStatus,friendbotHash:state.friendbotHash??null,trustlineHash:state.hash,trustlineLedger:confirmed.ledger_attr,trustlineSuccessful:confirmed.successful,officialUsdcBalance:line.balance,hostedBrowserHashLookups:lookups,hostedBrowserRealPosts:posts,identicalSavedSignedEnvelopeSubmitted:posts===1,installedWallet:false,walletHarness:'isolated test-only Freighter address harness; no new signature during recovery',pageErrors,passed:true};
if(initialHashStatus==='CONFIRMED'&&existsSync(evidencePath)){
  const previous=JSON.parse(readFileSync(evidencePath,'utf8'));
  assert.equal(previous.trustlineHash,state.hash);
  assert.equal(previous.trustlineLedger,confirmed.ledger_attr);
  console.log(JSON.stringify({replayConfirmed:true,replaySubmitted:false,trustlineHash:state.hash,ledger:confirmed.ledger_attr,passed:true}));
}else{
  const temp=`${evidencePath}.tmp`,fd=openSync(temp,'w',0o600);try{writeSync(fd,JSON.stringify(evidence,null,2));fsyncSync(fd);}finally{closeSync(fd);}renameSync(temp,evidencePath);
  console.log(JSON.stringify(evidence,null,2));
}
