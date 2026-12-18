import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {Address,TransactionBuilder,scValToNative} from '@stellar/stellar-sdk';
import {identity,read,SAC} from '../../scripts/testnet-lib.mjs';
import {BlindSignalClient} from '../../packages/sdk/src/index.ts';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const vaultId=12n,amount=5_000_000n,owner=identity('buyer'),agent=identity('agent');
const provider=identity('provider');
const chain=new BlindSignalClient(manifest);
const statePath='private/agent-vault-owner-live-2026-12-18.json';
const evidencePath='docs/evidence/ui/agent-vault-owner-live-2026-12-18.json';
const state=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')):{deploymentId:manifest.deploymentId,vaultId:String(vaultId),owner:owner.publicKey(),agent:agent.publicKey()};
assert.equal(state.deploymentId,manifest.deploymentId);assert.equal(state.vaultId,String(vaultId));assert.equal(state.owner,owner.publicKey());assert.equal(state.agent,agent.publicKey());
function save(){const temporary=`${statePath}.tmp`;writeFileSync(temporary,JSON.stringify(state),{mode:0o600});renameSync(temporary,statePath);}
const balance=async address=>BigInt(await read(identity('deployer'),SAC,'balance',[Address.fromString(address).toScVal()]));
await chain.verifyDeployment();
if(!state.before){
 const vault=await chain.getVault(vaultId);assert.equal(vault.owner,owner.publicKey());assert.equal(vault.agent,agent.publicKey());assert.equal(vault.available,0n);assert.equal(vault.pending,0n);assert.equal(vault.revoked,false);
 const accounting=await chain.getAccounting(),counters=await chain.getCounters();
 state.before={buyerAtomic:String(await balance(owner.publicKey())),providerAtomic:String(await balance(provider.publicKey())),protocolAtomic:String(await balance(manifest.protocolId)),availableAtomic:String(accounting.available),pendingAtomic:String(accounting.pending),jobCount:String(counters.jobs)};save();
}
const steps={deposit:{method:'deposit_vault',args:[vaultId,amount],button:'Review deposit'},revoke:{method:'revoke_vault',args:[vaultId],button:'Revoke this agent'},withdraw:{method:'withdraw_vault',args:[vaultId,amount],button:'Review withdrawal'}};
async function reconcile(slot){
 const saved=state[slot];if(!saved)return false;
 const result=await chain.server.getTransaction(saved.hash);
 if(result.status==='SUCCESS')return true;
 if(result.status==='FAILED')throw new Error(`PRIOR_${slot.toUpperCase()}_FAILED:${saved.hash}`);
 if(!saved.submitRequestedAtUtc)throw new Error(`PRIOR_${slot.toUpperCase()}_SIGNED_NOT_SUBMITTED:${saved.hash}`);
 const recovered=await chain.recoverSigned(steps[slot].method,saved.hash,saved.signedXdr,owner.publicKey());
 if(recovered.status!=='SUCCESS')throw new Error(`PRIOR_${slot.toUpperCase()}_UNRESOLVED:${saved.hash}:${recovered.status}`);
 return true;
}
async function assertStage(slot){
 const vault=await chain.getVault(vaultId),buyer=await balance(owner.publicKey()),providerBalance=await balance(provider.publicKey()),protocolBalance=await balance(manifest.protocolId),accounting=await chain.getAccounting();
 const expectedAvailable=slot==='withdraw'?0n:amount;
 assert.equal(vault.available,expectedAvailable);assert.equal(vault.pending,0n);assert.equal(vault.revoked,slot!=='deposit');
 assert.equal(buyer,BigInt(state.before.buyerAtomic)-(slot==='withdraw'?0n:amount));
 assert.equal(providerBalance,BigInt(state.before.providerAtomic));
 assert.equal(protocolBalance,BigInt(state.before.protocolAtomic)+(slot==='withdraw'?0n:amount));
 assert.equal(accounting.available,BigInt(state.before.availableAtomic)+expectedAvailable);
 assert.equal(accounting.pending,BigInt(state.before.pendingAtomic));
 assert.equal((await chain.getCounters()).jobs,BigInt(state.before.jobCount));
 return {vaultAvailableAtomic:String(vault.available),vaultPendingAtomic:String(vault.pending),revoked:vault.revoked,buyerAtomic:String(buyer),providerAtomic:String(providerBalance),protocolAtomic:String(protocolBalance),accountingAvailableAtomic:String(accounting.available)};
}
const completed=['deposit','revoke','withdraw'].filter(slot=>!!state[slot]);
for(const slot of completed)await reconcile(slot);
if(completed.length)await assertStage(completed.at(-1));
const pending=['deposit','revoke','withdraw'].filter(slot=>!state[slot]);
const priorEvidence=existsSync(evidencePath)?JSON.parse(readFileSync(evidencePath,'utf8')):null;
let browserResult=state.browserResult??priorEvidence?.browser??{walletBridge:'ISOLATED_NODE_SIGNER_NOT_INSTALLED_VARIAL',transactionSignatureRequests:0,pageErrors:[],mobileOverflow:false,invalidWithdrawalBlockedBeforeSigning:false};
if(pending.length){
 const browser=await chromium.launch({headless:true});const pageErrors=[],walletRequests=[];
 try{
  const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage();page.on('pageerror',error=>pageErrors.push(error.message));
  await page.exposeBinding('__vaultOwnerWallet',async(_source,request)=>{
   walletRequests.push(request.type);
   if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:owner.publicKey()};
   if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
   if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
   assert.equal(request.type,'SUBMIT_TRANSACTION');assert.equal(request.accountToSign,owner.publicKey());assert.equal(request.networkPassphrase,manifest.networkPassphrase);
   const tx=TransactionBuilder.fromXDR(request.transactionXdr,manifest.networkPassphrase);
   assert.equal(tx.source,owner.publicKey());assert.equal(tx.operations.length,1);assert(BigInt(tx.fee)<=2_000_000n);
   const op=tx.operations[0];assert.equal(op.type,'invokeHostFunction');assert.equal(op.func.type,'hostFunctionTypeInvokeContract');
   const invocation=op.func.invokeContract;assert.equal(Address.fromScAddress(invocation.contractAddress).toString(),manifest.protocolId);
   const slot=Object.keys(steps).find(name=>steps[name].method===invocation.functionName.toString());assert(slot&&pending.includes(slot));assert(!state[slot]);
   assert.deepEqual(invocation.args.map(scValToNative),steps[slot].args);
   tx.sign(owner);
   state[slot]={hash:Buffer.from(tx.hash()).toString('hex'),signedXdr:tx.toXDR(),method:steps[slot].method};save();
   return {signedTransaction:tx.toXDR(),signerAddress:owner.publicKey()};
  });
  await context.addInitScript(()=>{window.freighter=true;window.addEventListener('message',event=>{const request=event.data;if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;Promise.resolve(window.__vaultOwnerWallet(request)).then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin)).catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));});});
  await page.goto(`https://blind-signal.vercel.app/agents/${vaultId}`,{waitUntil:'networkidle',timeout:90000});
  await page.locator('#main-content').getByRole('button',{name:'Connect wallet'}).click();
  async function run(slot){
   await page.reload({waitUntil:'networkidle'});
   const connect=page.locator('#main-content').getByRole('button',{name:'Connect wallet'});
   if(await connect.count())await connect.click();
   await expect(page.getByLabel('Amount in test USDC')).toBeVisible({timeout:30000});
   const spec=steps[slot];
   if(slot==='withdraw'){
    await page.getByRole('button',{name:'Withdraw',exact:true}).click();
    await page.getByLabel('Amount in test USDC').fill('0.60');
    const signedBefore=walletRequests.filter(type=>type==='SUBMIT_TRANSACTION').length;
    await page.getByRole('button',{name:'Review withdrawal'}).click();
    await expect(page.getByRole('dialog',{name:'Review withdrawal'}).getByText(/Withdrawal exceeds available funds/)).toBeVisible();
    assert.equal(walletRequests.filter(type=>type==='SUBMIT_TRANSACTION').length,signedBefore);
    await page.keyboard.press('Escape');
    browserResult.invalidWithdrawalBlockedBeforeSigning=true;
   }
   if(slot!=='revoke')await page.getByLabel('Amount in test USDC').fill('0.50');
   await page.getByRole('button',{name:spec.button}).click();
   const dialog=page.getByRole('dialog',{name:spec.button});
   await expect(dialog.getByRole('button',{name:'Review in wallet & sign'})).toBeEnabled({timeout:45000});
   await dialog.getByRole('button',{name:'Review in wallet & sign'}).click();
   await expect(dialog.getByRole('button',{name:'Submit signed transaction on Testnet'})).toBeVisible({timeout:30000});
   assert(state[slot]);assert.equal((await chain.server.getTransaction(state[slot].hash)).status,'NOT_FOUND');
   state[slot].submitRequestedAtUtc=new Date().toISOString();save();
   await dialog.getByRole('button',{name:'Submit signed transaction on Testnet'}).click();
   await expect.poll(async()=>(await chain.server.getTransaction(state[slot].hash)).status,{timeout:90000}).toBe('SUCCESS');
   await expect(page.getByRole('dialog',{name:'Confirmed on Testnet'}).getByRole('button',{name:'Done'})).toBeVisible({timeout:30000});
   await page.getByRole('dialog',{name:'Confirmed on Testnet'}).getByRole('button',{name:'Done'}).click();
   await assertStage(slot);
  }
  for(const slot of pending)await run(slot);
  await page.reload({waitUntil:'networkidle'});
  const reconnect=page.locator('#main-content').getByRole('button',{name:'Connect wallet'});
  if(await reconnect.count())await reconnect.click();
  await expect(page.getByRole('button',{name:'Already revoked'})).toBeDisabled({timeout:30000});
  await expect(page.getByText('Revoked',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Review deposit'})).toBeDisabled();
  await expect(page.getByText('Depositing cannot restore agent access.',{exact:false})).toBeVisible();
  await page.waitForTimeout(5000);
  await page.screenshot({path:'docs/evidence/ui/agent-vault-owner-final-390-2026-12-18.png',fullPage:true});
  browserResult={...browserResult,transactionSignatureRequests:walletRequests.filter(type=>type==='SUBMIT_TRANSACTION').length,pageErrors,mobileOverflow:await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)};
  assert.equal(browserResult.mobileOverflow,false);assert.deepEqual(pageErrors,[]);
  state.browserResult=browserResult;save();
  await context.close();
 }finally{await browser.close();}
}
if(!pending.length){
 const browser=await chromium.launch({headless:true});const pageErrors=[],walletRequests=[];
 try{
  const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage();
  page.on('pageerror',error=>pageErrors.push(error.message));
  await page.exposeBinding('__vaultOwnerWallet',async(_source,request)=>{
   walletRequests.push(request.type);
   if(request.type==='REQUEST_ACCESS'||request.type==='REQUEST_PUBLIC_KEY')return {publicKey:owner.publicKey()};
   if(request.type==='REQUEST_CONNECTION_STATUS')return {isConnected:true};
   if(request.type==='REQUEST_NETWORK_DETAILS')return {networkDetails:{network:'testnet',networkName:'Testnet',networkUrl:'',networkPassphrase:manifest.networkPassphrase}};
   if(request.type==='SUBMIT_BLOB'){
    assert.equal(request.accountToSign,owner.publicKey());
    const digest=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(request.blob)])).digest();
    return {signedBlob:Buffer.from(owner.sign(digest)).toString('base64'),signerAddress:owner.publicKey()};
   }
   throw new Error(`Read-only replay refused wallet action ${request.type}`);
  });
  await context.addInitScript(()=>{window.freighter=true;window.addEventListener('message',event=>{const request=event.data;if(event.source!==window||request?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;Promise.resolve(window.__vaultOwnerWallet(request)).then(response=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...response},window.location.origin)).catch(error=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,apiError:{code:-1,message:String(error)}},window.location.origin));});});
  await page.goto(`https://blind-signal.vercel.app/agents/${vaultId}`,{waitUntil:'networkidle',timeout:90000});
  const connect=page.locator('#main-content').getByRole('button',{name:'Connect wallet'});
  if(await connect.count())await connect.click();
  await page.locator('#main-content').getByRole('button',{name:'Sign in with wallet'}).first().click();
  await expect(page.getByRole('heading',{name:'Verify wallet ownership'})).toHaveCount(0,{timeout:30000});
  await expect(page.getByRole('heading',{name:'Test a denied purchase'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Already revoked'})).toBeDisabled({timeout:30000});
  await expect(page.getByText('Revoked',{exact:true})).toBeVisible();
  await expect(page.getByText('Wallet ownership verified')).toBeHidden({timeout:10000});
  const accessibility=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  assert.deepEqual(accessibility.violations.map(violation=>({id:violation.id,nodes:violation.nodes.map(node=>node.target)})),[]);
  await page.evaluate(()=>{window.scrollTo(0,0);if(document.activeElement instanceof HTMLElement)document.activeElement.blur();});
  await page.screenshot({path:'docs/evidence/ui/agent-vault-owner-final-390-2026-12-18.png',fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(pageErrors,[]);
  assert.equal(walletRequests.filter(type=>type==='SUBMIT_TRANSACTION').length,0);
  browserResult={...browserResult,authenticatedReplayMessageSignatures:walletRequests.filter(type=>type==='SUBMIT_BLOB').length,authenticatedReplayTransactionSignatures:0,authenticatedReplayA11yViolations:0,revokedDepositBlockedBeforeSigning:true};
  await context.close();
 }finally{await browser.close();}
}
for(const slot of ['deposit','revoke','withdraw']){assert(state[slot]);await reconcile(slot);}
const final=await assertStage('withdraw');
const transactions={};
for(const slot of ['deposit','revoke','withdraw']){
 const hash=state[slot].hash,tx=await chain.server.getTransaction(hash);assert.equal(tx.status,'SUCCESS');
 const response=await fetch(`${manifest.horizonUrl}/transactions/${hash}`,{signal:AbortSignal.timeout(30000)});assert.equal(response.status,200);const horizon=await response.json();assert.equal(horizon.successful,true);assert.equal(horizon.source_account,owner.publicKey());
 const effectResponse=await fetch(`${manifest.horizonUrl}/transactions/${hash}/effects?limit=200`,{signal:AbortSignal.timeout(30000)});assert.equal(effectResponse.status,200);
 const effects=(await effectResponse.json())._embedded.records.filter(effect=>effect.asset_code==='USDC'&&effect.asset_issuer===manifest.asset.issuer).map(effect=>({type:effect.type,amount:effect.amount}));
 assert.deepEqual(effects,slot==='deposit'?[{type:'account_debited',amount:'0.5000000'},{type:'contract_credited',amount:'0.5000000'}]:slot==='withdraw'?[{type:'contract_debited',amount:'0.5000000'},{type:'account_credited',amount:'0.5000000'}]:[]);
 transactions[slot]={hash,ledger:tx.ledger,source:horizon.source_account,officialUsdcEffects:effects};
}
const evidence={observedAtUtc:new Date().toISOString(),network:'Stellar Testnet',deploymentId:manifest.deploymentId,vaultId:String(vaultId),owner:owner.publicKey(),agent:agent.publicKey(),depositAtomic:String(amount),before:state.before,final,transactions,browser:browserResult,screenshot:'docs/evidence/ui/agent-vault-owner-final-390-2026-12-18.png',scope:'HOSTED_BROWSER_WITH_ISOLATED_NODE_TESTNET_SIGNER_NOT_INSTALLED_VARIAL',replaySentTransactions:0,passed:true};
writeFileSync(evidencePath,JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));
