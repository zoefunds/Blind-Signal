import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {TransactionBuilder,type Transaction} from '@stellar/stellar-sdk';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {deployment} from './protocol-lib.js';
import {identity,json} from './testnet-lib.mjs';

const path='docs/evidence/agent-available.json';
const owner=identity('buyer'),agent=identity('agent');
const client=new BlindSignalClient(deployment,{publicKey:owner.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async xdr=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(owner);return tx.toXDR();}});
await client.verifyDeployment();
const service=await client.getService(1n);
const quote=await client.quote(1n,500n);
let vaultId:bigint,creationHash:string;
const prior=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):null;
if(prior?.creationHash){
  creationHash=prior.creationHash;
  const tx=await client.server.getTransaction(creationHash);
  if(tx.status!=='SUCCESS')throw new Error(`VAULT_RECONCILIATION_REQUIRED:${creationHash}:${tx.status}`);
  vaultId=client.abi.spec.funcResToNative('create_vault',tx.returnValue!) as bigint;
}else{
  const ledger=await client.ledger();
  const params={agent:agent.publicKey(),allowed:[1n],deposit:0n,per_job_max:service.terms.price,gross_cap:service.terms.price*2n,expires_at:ledger.timestamp+3600n};
  const created=await client.mutate<bigint>('create_vault',{owner:owner.publicKey(),params},hash=>json(path,{stage:'SIGNED_UNRESOLVED',creationHash:hash}));
  if(created.status!=='SUCCESS')throw new Error(`VAULT_RECONCILIATION_REQUIRED:${created.hash}:${created.status}`);
  vaultId=created.result;creationHash=created.hash;
}
const beforeVault=await client.getVault(vaultId);
const beforeCounters=await client.getCounters();
assert.equal(beforeVault.available,0n);
assert.equal(beforeVault.gross_reserved_ever,0n);
assert(beforeVault.gross_cap>=quote.price);
const {expiresAt,fee,payout,asOfLedger,...terms}=quote;
let error='';
try{await client.buildMutation('create_agent_job',{id:vaultId,quote:terms},agent.publicKey());}catch(cause){error=String(cause);}
assert.match(error,/Error\(Contract, #19\)/,'contract must reject insufficient available balance');
const afterVault=await client.getVault(vaultId);
const afterCounters=await client.getCounters();
assert.deepEqual(afterVault,beforeVault);
assert.equal(afterCounters.jobs,beforeCounters.jobs);
const evidence={network:'Stellar Testnet',stage:'CONFIRMED',vaultId:String(vaultId),creationHash,depositAtomic:'0',availableAtomic:'0',priceAtomic:String(quote.price),grossCapAtomic:String(beforeVault.gross_cap),contractError:'Available #19',jobsBefore:String(beforeCounters.jobs),jobsAfter:String(afterCounters.jobs),vaultUnchanged:true,passed:true};
json(path,evidence);
console.log(JSON.stringify(evidence));
