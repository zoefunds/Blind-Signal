import assert from 'node:assert/strict';
import {existsSync,readFileSync,openSync,writeSync,fsyncSync,closeSync,renameSync} from 'node:fs';
import {Address,TransactionBuilder,type Transaction} from '@stellar/stellar-sdk';
import {identity,SAC,json,openPrivate,read} from './testnet-lib.mjs';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {processJob} from '../apps/provider/src/worker.ts';
import {openBrowserBackup} from '../apps/provider/src/browser-backup.ts';
import {parseDeployment} from '../packages/config/src/index.ts';
import deployment from '../deployments/testnet.json' with {type:'json'};
const manifest=parseDeployment(deployment);

const buyer=identity('buyer'),provider=identity('provider-browser');
const statePath='private/browser-provider-settlement-intent.json';
const state=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')):{deploymentId:deployment.deploymentId,serviceId:'7',buyer:buyer.publicKey(),provider:provider.publicKey()};
assert.equal(state.deploymentId,deployment.deploymentId);assert.equal(state.serviceId,'7');assert.equal(state.buyer,buyer.publicKey());assert.equal(state.provider,provider.publicKey());
function save(){const temp=`${statePath}.tmp`,fd=openSync(temp,'w',0o600);try{writeSync(fd,JSON.stringify(state));fsyncSync(fd);}finally{closeSync(fd);}renameSync(temp,statePath);}
const signer=(key:ReturnType<typeof identity>)=>({publicKey:key.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async(xdr:string)=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(key);return tx.toXDR();}});
const buyerClient=new BlindSignalClient(deployment,signer(buyer)),providerClient=new BlindSignalClient(deployment,signer(provider));await buyerClient.verifyDeployment();
const backupPath='private/provider-browser-snapshot-7-v1.encrypted.json',localBackupSecret=openPrivate('private/provider-browser-backup-7.enc.json') as {password:string};
await assert.rejects(openBrowserBackup(backupPath,localBackupSecret.password,manifest,8n),/BROWSER_BACKUP_DOMAIN_MISMATCH/);
await assert.rejects(openBrowserBackup(backupPath,localBackupSecret.password,{...manifest,deploymentId:'0'.repeat(64)},7n),/BROWSER_BACKUP_DOMAIN_MISMATCH/);
await assert.rejects(openBrowserBackup(backupPath,'definitely-wrong-password',manifest,7n));
async function balance(address:string){return BigInt(await read(identity('deployer'),SAC,'balance',[Address.fromString(address).toScVal()]));}
async function balances(){return {buyer:String(await balance(buyer.publicKey())),provider:String(await balance(provider.publicKey())),treasury:String(await balance(deployment.treasury)),protocol:String(await balance(deployment.protocolId))};}
async function confirmed(hash:string){const tx=await buyerClient.server.getTransaction(hash);if(tx.status!=='SUCCESS')throw new Error(`PRIOR_INTENT_RECONCILIATION_REQUIRED:${hash}:${tx.status}`);return tx;}
async function mutate(client:BlindSignalClient,method:any,args:object,key:string){if(state[key])return confirmed(state[key]);const result=await client.mutate(method,args,hash=>{state[key]=hash;save();});if(result.status!=='SUCCESS')throw new Error(`PENDING_RECONCILE_BEFORE_RETRY:${result.hash}`);return confirmed(result.hash);}
if(!state.balancesBefore){state.balancesBefore=await balances();save();}
const before=state.balancesBefore;
const serviceBefore=await providerClient.getService(7n);assert.equal(serviceBefore.provider,provider.publicKey());assert.equal(serviceBefore.latest,1n);
if(!serviceBefore.active&&!state.activationHash)await mutate(providerClient,'set_service_active',{id:7n,active:true},'activationHash');
if(state.activationHash)await confirmed(state.activationHash);
if(!state.fundingHash){
 const quote=await buyerClient.quote(7n,500n);assert.equal(quote.price,5_000_000n);assert.equal(quote.snapshot_version,1n);
 const {expiresAt,fee,payout,asOfLedger,...terms}=quote;const result=await buyerClient.createDirectJob(terms,hash=>{state.fundingHash=hash;save();});if(result.status!=='SUCCESS')throw new Error(`FUNDING_PENDING_RECONCILE:${result.hash}`);state.jobId=String(result.result);save();
}
const funded=await confirmed(state.fundingHash);const derivedId=buyerClient.abi.spec.funcResToNative('create_direct_job',funded.returnValue) as bigint;assert.equal(String(derivedId),state.jobId??String(derivedId));state.jobId=String(derivedId);save();
let job=await buyerClient.getJob(derivedId);assert.equal(job.terms.provider,provider.publicKey());assert.equal(job.terms.service_id,7n);assert.equal(job.terms.price,5_000_000n);
if(job.status===1){await processJob(derivedId,{providerIdentity:'provider-browser',browserBackupPath:backupPath,backupPassword:localBackupSecret.password});job=await buyerClient.getJob(derivedId);}
assert.equal(job.status,2);assert(job.proof_digest);
const workerEvidencePath=`docs/evidence/worker-job-${derivedId}.json`;assert(existsSync(workerEvidencePath));const workerEvidence=JSON.parse(readFileSync(workerEvidencePath,'utf8'));
if(!state.deactivationHash){const service=await providerClient.getService(7n);if(service.active)await mutate(providerClient,'set_service_active',{id:7n,active:false},'deactivationHash');}
if(state.deactivationHash)await confirmed(state.deactivationHash);const terminalService=await providerClient.getService(7n);assert.equal(terminalService.active,false);
const after=await balances(),price=5_000_000n,fee=100_000n,payout=4_900_000n;
assert.equal(BigInt(after.buyer),BigInt(before.buyer)-price);assert.equal(BigInt(after.provider),BigInt(before.provider)+payout);assert.equal(BigInt(after.treasury),BigInt(before.treasury)+fee);assert.equal(BigInt(after.protocol),BigInt(before.protocol));
const settlementHash=JSON.parse(readFileSync(`docs/evidence/worker-${deployment.deploymentId.slice(0,12)}-${derivedId}-settle.json`,'utf8')).hash;const settlement=await confirmed(settlementHash);
const evidence={network:'Stellar Testnet',deploymentId:deployment.deploymentId,serviceId:'7',snapshotVersion:'1',jobId:String(derivedId),fundingHash:state.fundingHash,fundingLedger:funded.ledger,settlementHash,settlementLedger:settlement.ledger,answer:job.answer,proofDigest:Buffer.from(job.proof_digest).toString('hex'),activationHash:state.activationHash??null,deactivationHash:state.deactivationHash??null,balancesBefore:before,balancesAfter:after,priceAtomic:String(price),payoutAtomic:String(payout),feeAtomic:String(fee),workerProofMs:workerEvidence.provingMs,backupWrongServiceRejected:true,backupWrongDeploymentRejected:true,backupWrongPassphraseRejected:true,serviceActiveAfter:false,passed:true};
json('docs/evidence/browser-provider-settlement.json',evidence);console.log(JSON.stringify(evidence));
process.exit(0);
