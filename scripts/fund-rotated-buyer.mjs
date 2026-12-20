import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {identity,horizon,network,NETWORK,USDC,Operation,TransactionBuilder,json} from './testnet-lib.mjs';

const source=identity('provider'),buyer=identity('buyer');
const legacyAddress=JSON.parse(readFileSync('private/legacy-buyer.enc.json','utf8')).publicKey;
const amount='5.0000000';
const markerPath='private/rotated-buyer-funding.json';
assert.notEqual(buyer.publicKey(),legacyAddress,'Rotated buyer must not share the installed-wallet address');
await network();
const assetBalance=account=>account.balances.find(entry=>entry.asset_code===USDC.code&&entry.asset_issuer===USDC.issuer)?.balance;
const atomic=value=>{assert(/^\d+\.\d{7}$/.test(value));return BigInt(value.replace('.',''));};
const sourceBefore=await horizon.loadAccount(source.publicKey());
const buyerBefore=await horizon.loadAccount(buyer.publicKey());
assert(assetBalance(buyerBefore)!==undefined,'Rotated buyer needs the official Circle trustline');

let marker;
const resumed=existsSync(markerPath);
if(resumed)marker=JSON.parse(readFileSync(markerPath,'utf8'));
else {
  assert(assetBalance(sourceBefore)&&atomic(assetBalance(sourceBefore))>=50_000_000n,'Local provider needs five official test USDC');
  const tx=new TransactionBuilder(sourceBefore,{networkPassphrase:NETWORK,fee:'1000'})
    .addOperation(Operation.payment({destination:buyer.publicKey(),asset:USDC,amount}))
    .setTimeout(180).build();
  tx.sign(source);
  marker={network:'Stellar Testnet',source:source.publicKey(),destination:buyer.publicKey(),amount,hash:Buffer.from(tx.hash()).toString('hex'),signedXdr:tx.toXDR(),sourceBefore:assetBalance(sourceBefore),buyerBefore:assetBalance(buyerBefore)};
  writeFileSync(markerPath,JSON.stringify(marker),{mode:0o600,flag:'wx'});
}
assert.equal(marker.source,source.publicKey());
assert.equal(marker.destination,buyer.publicKey());
assert.equal(marker.amount,amount);
const signed=TransactionBuilder.fromXDR(marker.signedXdr,NETWORK);
assert.equal(Buffer.from(signed.hash()).toString('hex'),marker.hash);
assert.equal(signed.source,source.publicKey());
assert.equal(signed.operations.length,1);
assert.equal(signed.operations[0].type,'payment');
assert.equal(signed.operations[0].destination,buyer.publicKey());
assert.equal(signed.operations[0].asset.code,USDC.code);
assert.equal(signed.operations[0].asset.issuer,USDC.issuer);
assert.equal(signed.operations[0].amount,amount);

async function lookup(){try{return await horizon.transactions().transaction(marker.hash).call();}catch(error){if(error.response?.status===404)return null;throw error;}}
let confirmed=await lookup();
let broadcastCount=0;
if(!confirmed){
  if(!signed.timeBounds?.maxTime||Number(signed.timeBounds.maxTime)<=Math.floor(Date.now()/1000))throw new Error(`SIGNED_TRANSFER_EXPIRED_RECONCILE:${marker.hash}`);
  const current=await horizon.loadAccount(source.publicKey());
  if(BigInt(current.sequence)>=BigInt(signed.sequence))throw new Error(`SOURCE_SEQUENCE_CONSUMED_RECONCILE:${marker.hash}`);
  try {broadcastCount++;await horizon.submitTransaction(signed);} catch(error){
    confirmed=await lookup();
    if(!confirmed)throw new Error(`TRANSFER_OUTCOME_UNKNOWN_RECONCILE:${marker.hash}:${error.message}`);
  }
  for(let attempt=0;attempt<20&&!confirmed;attempt++){
    await new Promise(resolve=>setTimeout(resolve,1000));
    confirmed=await lookup();
  }
}
if(!confirmed)throw new Error(`TRANSFER_PENDING_RECONCILE:${marker.hash}`);
assert.equal(confirmed.successful,true,'Signed transfer failed on-chain');
const effects=await horizon.effects().forTransaction(marker.hash).limit(200).call();
const relevant=effects.records.filter(effect=>effect.asset_code===USDC.code&&effect.asset_issuer===USDC.issuer&&['account_debited','account_credited'].includes(effect.type));
assert(relevant.some(effect=>effect.type==='account_debited'&&effect.account===source.publicKey()&&effect.amount===amount),'Missing official-asset provider debit');
assert(relevant.some(effect=>effect.type==='account_credited'&&effect.account===buyer.publicKey()&&effect.amount===amount),'Missing official-asset rotated-buyer credit');
const sourceAfter=await horizon.loadAccount(source.publicKey()),buyerAfter=await horizon.loadAccount(buyer.publicKey());
json('docs/evidence/rotated-automation-buyer-2026-12-20.json',{
  network:'Stellar Testnet',oldInstalledWalletAddress:legacyAddress,newAutomationBuyer:buyer.publicKey(),fundingSource:source.publicKey(),
  officialAsset:{code:USDC.code,issuer:USDC.issuer},amount,hash:marker.hash,ledger:confirmed.ledger_attr,closedAtUtc:confirmed.created_at,successful:confirmed.successful,
  before:{source:marker.sourceBefore,buyer:marker.buyerBefore},after:{source:assetBalance(sourceAfter),buyer:assetBalance(buyerAfter)},
  officialAssetEffects:relevant.map(effect=>({type:effect.type,account:effect.account,amount:effect.amount})),
  resumedSavedSignedHash:resumed,broadcastCount,evidenceContainsPrivateKey:false,
});
console.log(JSON.stringify({newAutomationBuyer:buyer.publicKey(),hash:marker.hash,ledger:confirmed.ledger_attr,officialTestUsdcTransferred:amount,resumedSavedSignedHash:resumed,broadcastCount,passed:true}));
