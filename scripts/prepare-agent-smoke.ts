import {TransactionBuilder,type Transaction} from '@stellar/stellar-sdk';
import {identity,json} from './testnet-lib.mjs';
import {deployment} from './protocol-lib.js';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';

const owner=identity('buyer'),agent=identity('agent');
const client=new BlindSignalClient(deployment,{
 publicKey:owner.publicKey(),networkPassphrase:deployment.networkPassphrase,
 signTransaction:async xdr=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(owner);return tx.toXDR();}
});
await client.verifyDeployment();
const ledger=await client.ledger(),quote=await client.quote(1n,500n);
const deposit=quote.price*2n;
const params={agent:agent.publicKey(),allowed:[1n],deposit,per_job_max:quote.price,gross_cap:quote.price,expires_at:ledger.timestamp+3600n};
const path='docs/evidence/agent-vault-smoke.json';
const result=await client.mutate<bigint>('create_vault',{owner:owner.publicKey(),params},hash=>json(path,{deploymentId:deployment.deploymentId,stage:'SIGNED_UNRESOLVED',hash,agent:agent.publicKey()}));
if(result.status!=='SUCCESS')throw new Error(`VAULT_UNRESOLVED:${result.hash}`);
const vault=await client.getVault(result.result);
if(vault.available!==deposit||vault.agent!==agent.publicKey()||vault.gross_cap!==quote.price)throw new Error('VAULT_CHAIN_STATE_MISMATCH');
json(path,{deploymentId:deployment.deploymentId,stage:'CONFIRMED',vaultId:String(result.result),txHash:result.hash,owner:owner.publicKey(),agent:agent.publicKey(),depositAtomic:String(deposit),perJobMaxAtomic:String(quote.price),grossCapAtomic:String(quote.price)});
console.log(JSON.stringify({stage:'CONFIRMED',vaultId:String(result.result),txHash:result.hash}));
process.exit(0);
