import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {TransactionBuilder,type Transaction} from '@stellar/stellar-sdk';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {deployment} from './protocol-lib.js';
import {identity,json} from './testnet-lib.mjs';

// A zero-USDC, Testnet-only policy for the owner/agent control-path check.
// The hash is saved before broadcast and a rerun reconciles it.
const path='docs/evidence/agent-browser-vault-2026-12-17.json';
const owner=identity('buyer'),agent=identity('agent');
const client=new BlindSignalClient(deployment,{publicKey:owner.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async xdr=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(owner);return tx.toXDR();}});
await client.verifyDeployment();
let vaultId:bigint,creationHash:string;
const saved=existsSync(path)?JSON.parse(readFileSync(path,'utf8')) as {stage?:string;vaultId?:string;creationHash?:string;creationLedger?:number;creationConfirmedAt?:string}:null;
if(saved?.creationHash){
 creationHash=saved.creationHash;
 const tx=await client.server.getTransaction(creationHash);
 if(tx.status!=='SUCCESS')throw new Error(`VAULT_RECONCILIATION_REQUIRED:${tx.status}`);
 vaultId=client.abi.spec.funcResToNative('create_vault',tx.returnValue!) as bigint;
 if(saved.stage==='CONFIRMED'){
  assert.equal(saved.vaultId,String(vaultId));
  const vault=await client.getVault(vaultId);
  if(vault.owner!==owner.publicKey())throw new Error('HISTORICAL_VAULT_OWNER_MISMATCH: archived vault belongs to a different buyer identity');
  console.log(JSON.stringify({network:'Stellar Testnet',stage:'RECONCILED',vaultId:String(vaultId),creationHash,noNewSignature:true}));
  process.exit(0);
 }
}else{
 const service=await client.getService(1n),ledger=await client.ledger();
 const params={agent:agent.publicKey(),allowed:[1n],deposit:0n,per_job_max:service.terms.price,gross_cap:service.terms.price,expires_at:ledger.timestamp+7200n};
 const created=await client.mutate<bigint>('create_vault',{owner:owner.publicKey(),params},hash=>json(path,{network:'Stellar Testnet',stage:'SIGNED_UNRESOLVED',creationHash:hash}));
 if(created.status!=='SUCCESS')throw new Error(`VAULT_RECONCILIATION_REQUIRED:${created.status}`);
 vaultId=created.result;creationHash=created.hash;
}
const vault=await client.getVault(vaultId);
assert.equal(vault.owner,owner.publicKey());assert.equal(vault.agent,agent.publicKey());assert.equal(vault.available,0n);assert.equal(vault.pending,0n);
const evidence={network:'Stellar Testnet',stage:'CONFIRMED',vaultId:String(vaultId),creationHash,...(saved?.creationLedger?{creationLedger:saved.creationLedger,creationConfirmedAt:saved.creationConfirmedAt}:{}),owner:owner.publicKey(),agent:agent.publicKey(),availableAtomic:'0',pendingAtomic:'0',expiry:String(vault.expires_at),noUsdcDeposited:true,passed:true};
json(path,evidence);console.log(JSON.stringify(evidence));
