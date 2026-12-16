import {existsSync,readFileSync} from 'node:fs';
import {TransactionBuilder,type Transaction} from '@stellar/stellar-sdk';
import {identity,json} from './testnet-lib.mjs';
import {deployment} from './protocol-lib.js';
import {BlindSignalClient} from '../packages/sdk/src/index.js';

const owner=identity('buyer'),agent=identity('agent'),path=process.argv.includes('--timeout')?'docs/evidence/mcp-timeout-vault-smoke.json':'docs/evidence/mcp-vault-smoke.json';
const client=new BlindSignalClient(deployment,{publicKey:owner.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async xdr=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(owner);return tx.toXDR();}});
await client.verifyDeployment();
let prior=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):null;
let vaultId:bigint,hash:string;
if(prior?.hash||prior?.txHash){
  hash=prior.hash??prior.txHash;
  const tx=await client.server.getTransaction(hash);
  if(tx.status!=='SUCCESS')throw new Error(`VAULT_RECONCILIATION_REQUIRED:${hash}:${tx.status}`);
  vaultId=client.abi.spec.funcResToNative('create_vault',tx.returnValue!) as bigint;
}else{
  const ledger=await client.ledger(),quote=await client.quote(1n,500n);
  const params={agent:agent.publicKey(),allowed:[1n],deposit:quote.price*2n,per_job_max:quote.price,gross_cap:quote.price,expires_at:ledger.timestamp+3600n};
  const result=await client.mutate<bigint>('create_vault',{owner:owner.publicKey(),params},signedHash=>json(path,{deploymentId:deployment.deploymentId,stage:'SIGNED_UNRESOLVED',hash:signedHash}));
  if(result.status!=='SUCCESS')throw new Error(`VAULT_RECONCILIATION_REQUIRED:${result.hash}:${result.status}`);
  vaultId=result.result;hash=result.hash;
}
const vault=await client.getVault(vaultId),service=await client.getService(1n);
const initialDeposit=service.terms.price*2n;
if(vault.owner!==owner.publicKey()||vault.agent!==agent.publicKey()||vault.available>initialDeposit||vault.per_job_max!==service.terms.price||vault.gross_cap!==service.terms.price||vault.allowed.length!==1||vault.allowed[0]!==1n)throw new Error('MCP_VAULT_STATE_MISMATCH');
json(path,{deploymentId:deployment.deploymentId,stage:'CONFIRMED',vaultId:String(vaultId),txHash:hash,owner:owner.publicKey(),agent:agent.publicKey(),depositAtomic:String(initialDeposit),currentAvailableAtomic:String(vault.available),perJobMaxAtomic:String(vault.per_job_max),grossCapAtomic:String(vault.gross_cap)});
console.log(JSON.stringify({stage:'CONFIRMED',vaultId:String(vaultId),txHash:hash}));
