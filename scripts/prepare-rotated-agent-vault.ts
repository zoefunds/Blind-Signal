import assert from 'node:assert/strict';
import {existsSync,openSync,writeSync,fsyncSync,closeSync,renameSync,readFileSync} from 'node:fs';
import {TransactionBuilder,type Transaction} from '@stellar/stellar-sdk';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {deployment} from './protocol-lib.js';
import {identity,json} from './testnet-lib.mjs';

// One fresh policy for the rotated local buyer. Keep the signed envelope private;
// any interrupted attempt must reconcile its original hash before a new signature.
const label=process.argv[2]??'rotated-agent-vault-2026-12-20';
if(!/^[a-z0-9-]{1,64}$/.test(label))throw new Error('VAULT_RUN_LABEL_INVALID');
const statePath=`private/${label}.json`;
const evidencePath=`docs/evidence/${label}.json`;
const owner=identity('buyer'),agent=identity('agent');
const client=new BlindSignalClient(deployment,{
 publicKey:owner.publicKey(),networkPassphrase:deployment.networkPassphrase,
 signTransaction:async xdr=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(owner);return tx.toXDR();}
});
await client.verifyDeployment();
type State={owner:string;agent:string;hash:string;signedXdr:string;vaultId?:string};
function save(state:State){
 const tmp=`${statePath}.tmp`,fd=openSync(tmp,'w',0o600);
 try{writeSync(fd,JSON.stringify(state));fsyncSync(fd);}finally{closeSync(fd);}
 renameSync(tmp,statePath);
}
let state:State|undefined=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')) as State:undefined;
if(!state&&existsSync(evidencePath))throw new Error('PUBLIC_VAULT_EVIDENCE_EXISTS_WITHOUT_LOCAL_INTENT: inspect the recorded vault; do not sign a duplicate');
if(state){
 assert.equal(state.owner,owner.publicKey());assert.equal(state.agent,agent.publicKey());
 assert.match(state.hash,/^[a-f0-9]{64}$/);
 const transaction=await client.server.getTransaction(state.hash);
 if(transaction.status!=='SUCCESS')throw new Error(`ORIGINAL_VAULT_HASH_REQUIRES_RECONCILIATION:${state.hash}:${transaction.status}`);
 const id=client.abi.spec.funcResToNative('create_vault',transaction.returnValue!) as bigint;
 if(state.vaultId)assert.equal(state.vaultId,String(id));
 state.vaultId=String(id);save(state);
}else{
 const service=await client.getService(1n),quote=await client.quote(1n,500n),ledger=await client.ledger();
 assert.equal(service.active,true);assert.equal(quote.price,5_000_000n);
 const params={agent:agent.publicKey(),allowed:[1n],deposit:quote.price,per_job_max:quote.price,gross_cap:quote.price,expires_at:ledger.timestamp+14_400n};
 const result=await client.createVault(params,(hash,signedXdr)=>{
  state={owner:owner.publicKey(),agent:agent.publicKey(),hash,signedXdr};save(state);
 });
 if(result.status!=='SUCCESS')throw new Error(`ORIGINAL_VAULT_HASH_REQUIRES_RECONCILIATION:${result.hash}:${result.status}`);
 assert(state);state.vaultId=String(result.result);save(state);
}
assert(state?.vaultId);
const vault=await client.getVault(BigInt(state.vaultId));
assert.equal(vault.owner,owner.publicKey());assert.equal(vault.agent,agent.publicKey());
assert.deepEqual(vault.allowed,[1n]);
if(existsSync(evidencePath)){
 const earlier=JSON.parse(readFileSync(evidencePath,'utf8')) as {creationHash:string;vaultId:string;owner:string;agent:string};
 assert.equal(earlier.creationHash,state.hash);assert.equal(earlier.vaultId,state.vaultId);
 assert.equal(earlier.owner,vault.owner);assert.equal(earlier.agent,vault.agent);
 assert.equal(vault.available+vault.pending+vault.gross_reserved_ever,5_000_000n);
 console.log(JSON.stringify({network:'Stellar Testnet',stage:'RECONCILED',vaultId:state.vaultId,creationHash:state.hash,noNewSignature:true}));
 process.exit(0);
}
assert.equal(vault.available,5_000_000n);
assert.equal(vault.pending,0n);assert.equal(vault.gross_reserved_ever,0n);
assert.equal(vault.per_job_max,5_000_000n);assert.equal(vault.gross_cap,5_000_000n);
const transaction=await client.server.getTransaction(state.hash);
assert.equal(transaction.status,'SUCCESS');
const evidence={network:'Stellar Testnet',deploymentId:deployment.deploymentId,stage:'CONFIRMED',vaultId:state.vaultId,creationHash:state.hash,creationLedger:transaction.ledger,owner:owner.publicKey(),agent:agent.publicKey(),allowedServiceIds:['1'],depositAtomic:'5000000',perJobMaxAtomic:'5000000',grossCapAtomic:'5000000',availableAtomic:String(vault.available),pendingAtomic:String(vault.pending),grossReservedEverAtomic:String(vault.gross_reserved_ever),expiresAt:String(vault.expires_at),passed:true};
json(evidencePath,evidence);console.log(JSON.stringify(evidence));
