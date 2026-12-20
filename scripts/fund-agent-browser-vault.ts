import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {TransactionBuilder,type Transaction} from '@stellar/stellar-sdk';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {deployment} from './protocol-lib.js';
import {identity,json} from './testnet-lib.mjs';

// Dedicated Testnet acceptance transaction. The first signed hash is persisted
// before submission; re-entry reconciles that exact hash and never signs again.
const path='docs/evidence/agent-browser-funding-2026-12-17.json';
const owner=identity('buyer');
const client=new BlindSignalClient(deployment,{publicKey:owner.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async xdr=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(owner);return tx.toXDR();}});
await client.verifyDeployment();
const id=11n,price=5_000_000n;
async function balance(){
 const response=await fetch(`${deployment.horizonUrl}/accounts/${owner.publicKey()}`,{signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw new Error('HORIZON_ACCOUNT_UNAVAILABLE');
 const account=await response.json() as {balances:Array<{asset_type:string;asset_code?:string;asset_issuer?:string;balance:string}>};
 const asset=account.balances.find(item=>item.asset_code===deployment.asset.code&&item.asset_issuer===deployment.asset.issuer);
 if(!asset)throw new Error('OFFICIAL_USDC_TRUSTLINE_MISSING');
 const [whole,fraction='']=asset.balance.split('.');return BigInt(whole)*10_000_000n+BigInt(fraction.padEnd(7,'0'));
}
type Evidence={stage?:string;hash?:string;buyerBeforeAtomic?:string};
const prior=existsSync(path)?JSON.parse(readFileSync(path,'utf8')) as Evidence:null;
let hash:string,beforeAtomic=prior?.buyerBeforeAtomic??null;
if(prior?.hash){
 hash=prior.hash;
 const transaction=await client.server.getTransaction(hash);
 if(transaction.status!=='SUCCESS')throw new Error(`ORIGINAL_DEPOSIT_RECONCILIATION_REQUIRED:${transaction.status}`);
 if(prior.stage==='CONFIRMED'){
  const vault=await client.getVault(id);
  if(vault.owner!==owner.publicKey())throw new Error('HISTORICAL_VAULT_OWNER_MISMATCH: archived deposit belongs to a different buyer identity');
  console.log(JSON.stringify({network:'Stellar Testnet',stage:'RECONCILED',vaultId:String(id),hash,noNewSignature:true}));
  process.exit(0);
 }
}else{
 const quote=await client.quote(1n,500n),ledger=await client.ledger(),initial=await client.getVault(id);
 assert.equal(quote.price,price);
 assert.equal(initial.owner,owner.publicKey());assert.equal(initial.gross_cap,price);assert.equal(initial.per_job_max,price);
 assert.equal(initial.revoked,false);assert(initial.expires_at>ledger.timestamp+600n);
 assert.equal(initial.available,0n);assert.equal(initial.pending,0n);assert.equal(initial.gross_reserved_ever,0n);
 const before=await balance();assert(before>=price);
 beforeAtomic=String(before);
 const result=await client.mutate<undefined>('deposit_vault',{id,value:price},signedHash=>json(path,{network:'Stellar Testnet',stage:'SIGNED_UNRESOLVED',vaultId:String(id),hash:signedHash,buyerBeforeAtomic:String(before)}));
 if(result.status!=='SUCCESS')throw new Error(`ORIGINAL_DEPOSIT_RECONCILIATION_REQUIRED:${result.status}`);
 hash=result.hash;
}
const afterVault=await client.getVault(id),buyerAfter=await balance();
assert.equal(afterVault.owner,owner.publicKey());
assert(afterVault.available+afterVault.pending+afterVault.gross_reserved_ever>=price);
if(beforeAtomic)assert.equal(BigInt(beforeAtomic)-buyerAfter,price);
const evidence={network:'Stellar Testnet',stage:'CONFIRMED',vaultId:String(id),hash,amountAtomic:String(price),buyerBeforeAtomic:beforeAtomic,buyerAfterAtomic:String(buyerAfter),vaultAvailableAtomic:String(afterVault.available),vaultPendingAtomic:String(afterVault.pending),vaultGrossEverAtomic:String(afterVault.gross_reserved_ever),officialAsset:{code:deployment.asset.code,issuer:deployment.asset.issuer},passed:true};
json(path,evidence);console.log(JSON.stringify(evidence));
