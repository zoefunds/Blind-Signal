import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {json} from './testnet-lib.mjs';
import {deployment} from './protocol-lib.js';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';

const vaultEvidence=JSON.parse(readFileSync('docs/evidence/agent-vault-smoke.json','utf8'));
const traces=readdirSync('docs/evidence').filter(name=>/^agent-run-[a-f0-9]+\.json$/.test(name)).map(name=>JSON.parse(readFileSync(`docs/evidence/${name}`,'utf8')));
const trace=traces.find(item=>item.vaultId===vaultEvidence.vaultId&&item.trace.some((event:{stage:string;jobId?:string})=>event.stage==='FUNDED'));
assert(trace,'Agent funding trace missing');
const funding=trace.trace.find((event:{stage:string})=>event.stage==='FUNDED');
const client=new BlindSignalClient(deployment);
await client.verifyDeployment();
const vault=await client.getVault(BigInt(vaultEvidence.vaultId));
const receipt=await client.verifyReceipt(BigInt(funding.jobId));
const response=await fetch(`https://blind-signal-api.vercel.app/v1/jobs/${funding.jobId}/receipt`);
assert.equal(response.status,200);
const apiReceipt=(await response.json()).data;
const transactions=apiReceipt.transactions.map((row:{tx_hash:string})=>row.tx_hash);
assert.equal(vault.agent,vaultEvidence.agent);
assert.equal(vault.gross_reserved_ever,BigInt(vaultEvidence.grossCapAtomic));
assert.equal(vault.available,BigInt(vaultEvidence.depositAtomic)-vault.gross_reserved_ever);
assert.equal(vault.pending,0n);
assert.equal(receipt.proofVerifiedOnChain,true);
assert.equal(receipt.job.status,2);
assert(transactions.includes(funding.hash));
assert.equal(transactions.length,2);
json('docs/evidence/agent-autonomy-smoke.json',{
 deploymentId:deployment.deploymentId,vaultId:vaultEvidence.vaultId,jobId:funding.jobId,
 vaultDepositTx:vaultEvidence.txHash,agentFundingTx:funding.hash,providerSettlementTx:transactions.find((hash:string)=>hash!==funding.hash),
 proofVerifiedOnChain:true,answer:receipt.job.answer,availableAtomic:String(vault.available),pendingAtomic:String(vault.pending),grossReservedEverAtomic:String(vault.gross_reserved_ever),grossCapAtomic:String(vault.gross_cap),
 planner:'DETERMINISTIC',recommendation:trace.trace.find((event:{stage:string})=>event.stage==='RECOMMENDATION')?.text
});
console.log(JSON.stringify({status:'PASS',vaultId:vaultEvidence.vaultId,jobId:funding.jobId,proofVerifiedOnChain:true,transactions:transactions.length}));
process.exit(0);
