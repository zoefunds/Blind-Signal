import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {Account,Contract,TransactionBuilder,rpc,type Transaction} from '@stellar/stellar-sdk';
import {BlindSignalClient,hex} from '../packages/sdk/src/index.ts';
import {deployment} from './protocol-lib.js';
import {identity,json} from './testnet-lib.mjs';

const publicPath='docs/evidence/agent-competing-cap.json';
const signedPath='private/agent-competing-cap-signed.json';
const owner=identity('buyer'),agent=identity('agent');
const signer={publicKey:owner.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async(xdr:string)=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(owner);return tx.toXDR();}};
const client=new BlindSignalClient(deployment,signer);
await client.verifyDeployment();
let vaultId:bigint,creationHash:string;
const prior=existsSync(publicPath)?JSON.parse(readFileSync(publicPath,'utf8')):null;
if(prior?.creationHash){
  creationHash=prior.creationHash;
  const tx=await client.server.getTransaction(creationHash);
  if(tx.status!=='SUCCESS')throw new Error(`VAULT_RECONCILIATION_REQUIRED:${creationHash}:${tx.status}`);
  vaultId=client.abi.spec.funcResToNative('create_vault',tx.returnValue!) as bigint;
}else{
  const ledger=await client.ledger(),service=await client.getService(1n);
  const params={agent:agent.publicKey(),allowed:[1n],deposit:service.terms.price*2n,per_job_max:service.terms.price,gross_cap:service.terms.price,expires_at:ledger.timestamp+3600n};
  const created=await client.mutate<bigint>('create_vault',{owner:owner.publicKey(),params},hash=>json(publicPath,{stage:'VAULT_SIGNED_UNRESOLVED',creationHash:hash}));
  if(created.status!=='SUCCESS')throw new Error(`VAULT_RECONCILIATION_REQUIRED:${created.hash}:${created.status}`);
  vaultId=created.result;creationHash=created.hash;
}
const startingVault=await client.getVault(vaultId);
const startingCounters=await client.getCounters();
let prepared:{vaultId:string;transactions:[string,string];hashes:[string,string];startingJobs:string};
if(existsSync(signedPath)){
  prepared=JSON.parse(readFileSync(signedPath,'utf8'));
  assert.equal(prepared.vaultId,String(vaultId));
}else{
  assert.equal(startingVault.gross_reserved_ever,0n);
  assert.equal(startingVault.available,startingVault.gross_cap*2n);
  const {expiresAt,fee,payout,asOfLedger,...quote}=await client.quote(1n,500n);
  const source=await client.server.getAccount(agent.publicKey());
  const build=async(offset:bigint)=>{
    const account=new Account(agent.publicKey(),String(BigInt(source.sequenceNumber())+offset));
    const transaction=new TransactionBuilder(account,{fee:'1000',networkPassphrase:deployment.networkPassphrase})
      .addOperation(new Contract(deployment.protocolId).call('create_agent_job',...client.abi.spec.funcArgsToScVals('create_agent_job',{id:vaultId,quote})))
      .setTimeout(180).build();
    const simulation=await client.server.simulateTransaction(transaction);
    assert(rpc.Api.isSimulationSuccess(simulation),`both jobs must be valid before either is submitted: ${simulation.error}`);
    const signed=rpc.assembleTransaction(transaction,simulation).build();
    signed.sign(agent);
    return {xdr:signed.toXDR(),hash:hex(signed.hash())};
  };
  const first=await build(0n),second=await build(1n);
  prepared={vaultId:String(vaultId),transactions:[first.xdr,second.xdr],hashes:[first.hash,second.hash],startingJobs:String(startingCounters.jobs)};
  writeFileSync(signedPath,JSON.stringify(prepared),{flag:'wx',mode:0o600});
  json(publicPath,{stage:'JOBS_SIGNED_UNRESOLVED',vaultId:String(vaultId),creationHash,hashes:prepared.hashes});
}
const signed=prepared.transactions.map(xdr=>TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction);
for(let i=0;i<2;i++)assert.equal(hex(signed[i].hash()),prepared.hashes[i]);
async function submitIfUnknown(index:number){
  const known=await client.server.getTransaction(prepared.hashes[index]);
  if(known.status!=='NOT_FOUND')return known.status;
  const result=await client.server.sendTransaction(signed[index]);
  return result.status;
}
const firstSend=await submitIfUnknown(0);
const secondSend=await submitIfUnknown(1);
async function waitTerminal(hash:string){
  for(let i=0;i<45;i++){
    const tx=await client.server.getTransaction(hash);
    if(tx.status==='SUCCESS'||tx.status==='FAILED')return tx;
    await new Promise(resolve=>setTimeout(resolve,2000));
  }
  throw new Error(`TX_RECONCILIATION_REQUIRED:${hash}`);
}
const first=await waitTerminal(prepared.hashes[0]);
assert.equal(first.status,'SUCCESS','first competing job must fund');
if(secondSend==='ERROR')await submitIfUnknown(1);
const second=await waitTerminal(prepared.hashes[1]);
assert.equal(second.status,'FAILED','second competing job must fail after cap is spent');
assert.match(JSON.stringify(second.diagnosticEventsXdr??[]),/"contract":18/,'failed transaction must report GrossCap #18');
const jobId=client.abi.spec.funcResToNative('create_agent_job',first.returnValue!) as bigint;
const endingVault=await client.getVault(vaultId);
const endingCounters=await client.getCounters();
assert.equal(endingCounters.jobs,BigInt(prepared.startingJobs)+1n);
assert.equal(endingVault.gross_reserved_ever,endingVault.gross_cap);
assert.equal(endingVault.available,endingVault.gross_cap);
const evidence={network:'Stellar Testnet',stage:'CONFIRMED',vaultId:String(vaultId),creationHash,jobId:String(jobId),transactionHashes:prepared.hashes,initialSendStatuses:prior?.initialSendStatuses??[firstSend,secondSend],transactionStatuses:[first.status,second.status],transactionLedgers:[first.ledger,second.ledger],failedContractError:'GrossCap #18',startingJobs:prepared.startingJobs,endingJobs:String(endingCounters.jobs),grossReservedAtomic:String(endingVault.gross_reserved_ever),grossCapAtomic:String(endingVault.gross_cap),availableAtomic:String(endingVault.available),passed:true};
json(publicPath,evidence);
console.log(JSON.stringify(evidence));
