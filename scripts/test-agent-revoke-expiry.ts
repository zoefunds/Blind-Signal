import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {Account,Address,Contract,TransactionBuilder,rpc,scValToNative,type Transaction} from '@stellar/stellar-sdk';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {deployment} from './protocol-lib.js';
import {identity,json,SAC} from './testnet-lib.mjs';

const path='docs/evidence/agent-revoke-expiry.json';
const record:Record<string,any>=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):{};
if(record.passed){console.log(JSON.stringify({reconciled:true,vaultId:record.revokedVaultId,jobId:record.jobId,passed:true}));process.exit(0);}
const save=()=>json(path,record);
const owner=identity('buyer'),agent=identity('agent');
const signer=(key:any)=>({publicKey:key.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async(xdr:string)=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(key);return tx.toXDR();}});
const ownerClient=new BlindSignalClient(deployment,signer(owner));
const agentClient=new BlindSignalClient(deployment,signer(agent));
await ownerClient.verifyDeployment();
async function confirmed(hash:string){const tx=await ownerClient.server.getTransaction(hash);assert.equal(tx.status,'SUCCESS',`transaction ${hash} must reconcile`);return tx;}
async function balance(address:string){
  const account=await ownerClient.server.getAccount(owner.publicKey());
  const tx=new TransactionBuilder(new Account(owner.publicKey(),account.sequenceNumber()),{fee:'1000',networkPassphrase:deployment.networkPassphrase})
    .addOperation(new Contract(SAC).call('balance',Address.fromString(address).toScVal())).setTimeout(180).build();
  const sim=await ownerClient.server.simulateTransaction(tx);assert(rpc.Api.isSimulationSuccess(sim));
  return scValToNative(sim.result.retval) as bigint;
}
const beforeOwner=record.ownerBalanceBefore?BigInt(record.ownerBalanceBefore):await balance(owner.publicKey());
const beforeProtocol=record.protocolBalanceBefore?BigInt(record.protocolBalanceBefore):await balance(deployment.protocolId);
const beforeAccounting=record.accountingBefore?{available:BigInt(record.accountingBefore.available),pending:BigInt(record.accountingBefore.pending)}:await ownerClient.getAccounting();
Object.assign(record,{ownerBalanceBefore:String(beforeOwner),protocolBalanceBefore:String(beforeProtocol),accountingBefore:beforeAccounting});save();
const serviceId=3n;
const {expiresAt,fee,payout,asOfLedger,...quote}=await ownerClient.quote(serviceId,500n);
const price=quote.price;
assert.equal(price,5_000_000n);
let revokedVaultId:bigint;
if(record.revokedVaultHash){const tx=await confirmed(record.revokedVaultHash);revokedVaultId=ownerClient.abi.spec.funcResToNative('create_vault',tx.returnValue!) as bigint;}
else{
  const created=await ownerClient.mutate<bigint>('create_vault',{owner:owner.publicKey(),params:{agent:agent.publicKey(),allowed:[serviceId],deposit:price,per_job_max:price,gross_cap:price*2n,expires_at:(await ownerClient.ledger()).timestamp+3600n}},hash=>{record.revokedVaultHash=hash;record.stage='VAULT_SIGNED_UNRESOLVED';save();});
  assert.equal(created.status,'SUCCESS');revokedVaultId=created.result;
}
record.revokedVaultId=String(revokedVaultId);save();
let jobId:bigint;
if(record.agentJobHash){const tx=await confirmed(record.agentJobHash);jobId=ownerClient.abi.spec.funcResToNative('create_agent_job',tx.returnValue!) as bigint;}
else{const created=await agentClient.mutate<bigint>('create_agent_job',{id:revokedVaultId,quote},hash=>{record.agentJobHash=hash;record.stage='AGENT_JOB_SIGNED_UNRESOLVED';save();});assert.equal(created.status,'SUCCESS');jobId=created.result;}
record.jobId=String(jobId);save();
const funded=await ownerClient.getJob(jobId);
assert.equal(funded.status,1);
assert.equal(funded.terms.price,price);
if(record.revokeHash)await confirmed(record.revokeHash);
else{const revoked=await ownerClient.mutate<void>('revoke_vault',{id:revokedVaultId},hash=>{record.revokeHash=hash;record.stage='REVOKE_SIGNED_UNRESOLVED';save();});assert.equal(revoked.status,'SUCCESS');}
assert.equal((await ownerClient.getVault(revokedVaultId)).revoked,true);
const newQuote={...quote,valid_until:(await ownerClient.ledger()).timestamp+120n};
let revokedError='';
try{await agentClient.buildMutation('create_agent_job',{id:revokedVaultId,quote:newQuote},agent.publicKey());}
catch(cause){revokedError=String(cause);}
assert.match(revokedError,/Error\(Contract, #14\)/,'revoked agent must be denied');
assert.equal((await ownerClient.getJob(jobId)).status,1,'preexisting job remains funded after revoke');
record.revokedError=revokedError;record.stage='REVOKE_CHECKED';save();
while((await ownerClient.ledger()).timestamp<funded.terms.expires_at)await new Promise(resolve=>setTimeout(resolve,2000));
if(record.refundHash)await confirmed(record.refundHash);
else{const refunded=await ownerClient.mutate<void>('refund_job',{id:jobId},hash=>{record.refundHash=hash;record.stage='REFUND_SIGNED_UNRESOLVED';save();});assert.equal(refunded.status,'SUCCESS');}
assert.equal((await ownerClient.getJob(jobId)).status,3);
const refundedVault=await ownerClient.getVault(revokedVaultId);
assert.equal(refundedVault.revoked,true);
assert.equal(refundedVault.available,price);
assert.equal(refundedVault.pending,0n);
assert.equal(refundedVault.gross_reserved_ever,price);
record.refundedVault={available:String(refundedVault.available),pending:String(refundedVault.pending),grossReservedEver:String(refundedVault.gross_reserved_ever)};save();
if(record.withdrawHash)await confirmed(record.withdrawHash);
else{const withdrawn=await ownerClient.mutate<void>('withdraw_vault',{id:revokedVaultId,value:price},hash=>{record.withdrawHash=hash;record.stage='WITHDRAW_SIGNED_UNRESOLVED';save();});assert.equal(withdrawn.status,'SUCCESS');}
assert.equal((await ownerClient.getVault(revokedVaultId)).available,0n);

let expiredVaultId:bigint;
if(record.expiredVaultHash){const tx=await confirmed(record.expiredVaultHash);expiredVaultId=ownerClient.abi.spec.funcResToNative('create_vault',tx.returnValue!) as bigint;}
else{const created=await ownerClient.mutate<bigint>('create_vault',{owner:owner.publicKey(),params:{agent:agent.publicKey(),allowed:[serviceId],deposit:0n,per_job_max:price,gross_cap:price*2n,expires_at:(await ownerClient.ledger()).timestamp+15n}},hash=>{record.expiredVaultHash=hash;record.stage='EXPIRY_VAULT_SIGNED_UNRESOLVED';save();});assert.equal(created.status,'SUCCESS');expiredVaultId=created.result;}
record.expiredVaultId=String(expiredVaultId);save();
const expiry=(await ownerClient.getVault(expiredVaultId)).expires_at;
while((await ownerClient.ledger()).timestamp<expiry)await new Promise(resolve=>setTimeout(resolve,2000));
const freshQuote=await ownerClient.quote(serviceId,500n);
const {expiresAt:unusedExpiry,fee:unusedFee,payout:unusedPayout,asOfLedger:unusedLedger,...expiredQuote}=freshQuote;
let expiredError='';
try{await agentClient.buildMutation('create_agent_job',{id:expiredVaultId,quote:expiredQuote},agent.publicKey());}
catch(cause){expiredError=String(cause);}
assert.match(expiredError,/Error\(Contract, #15\)/,'expired vault must deny agent purchase');
assert.equal((await ownerClient.getVault(expiredVaultId)).gross_reserved_ever,0n);
assert.equal(await balance(owner.publicKey()),beforeOwner,'owner fully recovered original deposit');
assert.equal(await balance(deployment.protocolId),beforeProtocol,'protocol balance returned to baseline');
assert.deepEqual(await ownerClient.getAccounting(),beforeAccounting,'accounting returned to baseline');
Object.assign(record,{network:'Stellar Testnet',stage:'CONFIRMED',revokedError,expiredError,expiredAt:String(expiry),ownerRecovered:true,accountingRestored:true,passed:true});save();
console.log(JSON.stringify({revokedVaultId:String(revokedVaultId),jobId:String(jobId),expiredVaultId:String(expiredVaultId),revokedError,expiredError,passed:true}));
