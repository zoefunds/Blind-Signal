import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {deployment} from './protocol-lib.js';
import {json} from './testnet-lib.mjs';

const vaultEvidence=JSON.parse(readFileSync('docs/evidence/constrained-mcp-vault-2026-12-20.json','utf8')) as {vaultId:string;creationHash:string;owner:string;agent:string};
const intentPath='docs/evidence/constrained-mcp-intent-2026-12-20.json';
const outputPath='docs/evidence/constrained-mcp-run-2026-12-20.json';
const chain=new BlindSignalClient(deployment);await chain.verifyDeployment();
const vaultId=BigInt(vaultEvidence.vaultId),vault=await chain.getVault(vaultId);
assert.equal(vault.owner,vaultEvidence.owner);assert.equal(vault.agent,vaultEvidence.agent);
const prior=existsSync(intentPath)?JSON.parse(readFileSync(intentPath,'utf8')) as {runId:string;vaultId:string;serviceId:string;threshold:string;expectedPriceAtomic:string;expectedSnapshotVersion:string}:null;
const current=prior?null:await chain.quote(1n,500n);
const intent=prior??{runId:'constrained-mcp-2026-12-20',vaultId:vaultEvidence.vaultId,serviceId:'1',threshold:'500',expectedPriceAtomic:String(current!.price),expectedSnapshotVersion:String(current!.snapshot_version)};
assert.equal(intent.vaultId,vaultEvidence.vaultId);assert.equal(intent.serviceId,'1');assert.equal(intent.threshold,'500');assert.equal(intent.expectedPriceAtomic,'5000000');
if(existsSync(outputPath)&&!existsSync(`private/mcp-runs/${intent.runId}.json`))throw new Error('PUBLIC_MCP_EVIDENCE_EXISTS_WITHOUT_LOCAL_INTENT: run the read-only verifier instead');
if(!prior)json(intentPath,intent);
const before=await chain.getCounters();
const transport=new StdioClientTransport({command:process.execPath,args:['--import=tsx','apps/mcp/src/server.ts'],cwd:process.cwd(),env:{...process.env,BLINDSIGNAL_MCP_AGENT:'local-testnet-agent',BLINDSIGNAL_MCP_VAULT_ID:intent.vaultId,BLINDSIGNAL_MCP_SERVICE_IDS:'1'},stderr:'pipe'});
const mcp=new Client({name:'blindsignal-constrained-mcp-live',version:'0.1.0'});
let result:{status:string;hash:string;jobId?:string;reconciled?:boolean}|undefined;
try{
 await mcp.connect(transport);
 for(let attempt=0;attempt<15;attempt++){
  const response=await mcp.callTool({name:'request_verified_query',arguments:intent});
  if(response.isError)throw new Error(`MCP_REQUEST_REQUIRES_INSPECTION:${JSON.stringify(response.content)}`);
  result=JSON.parse((response.content[0] as {text:string}).text);
  if(result?.status!=='PENDING')break;
  await new Promise(resolve=>setTimeout(resolve,3000));
 }
 assert.equal(result?.status,'SUCCESS');assert(result.jobId);
 const replay=await mcp.callTool({name:'request_verified_query',arguments:intent});
 assert(!replay.isError);
 const again=JSON.parse((replay.content[0] as {text:string}).text);
 assert.equal(again.hash,result.hash);assert.equal(again.jobId,result.jobId);
}finally{await mcp.close();}
assert(result?.hash&&result.jobId);
const jobId=BigInt(result.jobId),fundHash=result.hash;
let job=await chain.getJob(jobId);
for(let attempt=0;attempt<70&&job.status===1;attempt++){await new Promise(resolve=>setTimeout(resolve,3000));job=await chain.getJob(jobId);}
assert.equal(job.status,2);assert.equal(job.answer,true);
assert.equal(job.terms.funding.tag,'Vault');assert.equal(job.terms.funding.values[0],vaultId);
const finalVault=await chain.getVault(vaultId);
assert.equal(finalVault.available,0n);assert.equal(finalVault.pending,0n);assert.equal(finalVault.gross_reserved_ever,5_000_000n);
async function get<T>(url:string):Promise<T>{const response=await fetch(url,{headers:{'cache-control':'no-cache'},signal:AbortSignal.timeout(30000)});assert.equal(response.status,200,url);return await response.json() as T;}
type Tx={successful:boolean;ledger:number;source_account:string};
const tx=(hash:string)=>get<Tx>(`${deployment.horizonUrl}/transactions/${hash}`);
const vaultTx=await tx(vaultEvidence.creationHash),fundTx=await tx(fundHash);
assert.equal(vaultTx.source_account,vaultEvidence.owner);assert.equal(fundTx.source_account,vaultEvidence.agent);
assert.equal(vaultTx.successful,true);assert.equal(fundTx.successful,true);
type Receipt={data:{transactions:Array<{tx_hash:string;data:{data:{kind:string}}}>;proofVerifiedOnChain:boolean}};
let receipt:Receipt|undefined;
for(let attempt=0;attempt<20;attempt++){
 const response=await fetch(`https://blind-signal-api.vercel.app/v1/jobs/${jobId}/receipt`,{signal:AbortSignal.timeout(30000)});
 if(response.ok){receipt=await response.json() as Receipt;if(receipt.data.transactions.some(row=>row.data.data.kind==='settled'))break;}
 await new Promise(resolve=>setTimeout(resolve,2000));
}
assert.equal(receipt?.data.proofVerifiedOnChain,true);
assert(receipt.data.transactions.some(row=>row.tx_hash===fundHash&&row.data.data.kind==='job_funded'));
const settleHash=receipt.data.transactions.find(row=>row.data.data.kind==='settled')?.tx_hash;assert(settleHash);
const settleTx=await tx(settleHash);assert.equal(settleTx.successful,true);assert.equal(settleTx.source_account,job.terms.provider);
type Proof={data:{bundle:{proofHex:string;signalsHex:string[];vkHash:string}}};
const proof=await get<Proof>(`https://blind-signal-api.vercel.app/v1/jobs/${jobId}/proof`);
const verified=await chain.verifyReceipt(jobId,proof.data.bundle);
assert.equal(verified.proofVerifiedOnChain,true);assert.equal(verified.publicBundleVerified,true);
type Effect={type:string;account:string;asset_code?:string;asset_issuer?:string;amount?:string};
type Effects={_embedded:{records:Effect[]}};
const effects=await get<Effects>(`${deployment.horizonUrl}/transactions/${settleHash}/effects?limit=200`);
const official=(row:Effect)=>row.asset_code===deployment.asset.code&&row.asset_issuer===deployment.asset.issuer;
assert(effects._embedded.records.some(row=>official(row)&&row.type==='account_credited'&&row.account===job.terms.provider&&row.amount==='0.4900000'));
assert(effects._embedded.records.some(row=>official(row)&&row.type==='account_credited'&&row.account===deployment.treasury&&row.amount==='0.0100000'));
const after=await chain.getCounters();
if(existsSync(outputPath))assert.equal(after.jobs,before.jobs);else assert.equal(after.jobs,before.jobs+1n);
const evidence={network:'Stellar Testnet',deploymentId:deployment.deploymentId,signerGuard:'LOCAL_MCP_VAULT_AND_SERVICE_ALLOWLIST',runId:intent.runId,vaultId:intent.vaultId,jobId:String(jobId),vaultCreationHash:vaultEvidence.creationHash,vaultCreationLedger:vaultTx.ledger,agentFundingHash:fundHash,agentFundingLedger:fundTx.ledger,providerSettlementHash:settleHash,providerSettlementLedger:settleTx.ledger,expectedPriceAtomic:intent.expectedPriceAtomic,expectedSnapshotVersion:intent.expectedSnapshotVersion,answer:true,proofVerifiedOnChain:true,publicBundleVerified:true,providerCreditAtomic:'4900000',treasuryCreditAtomic:'100000',vaultAvailableAtomic:'0',vaultPendingAtomic:'0',vaultGrossReservedEverAtomic:'5000000',sameHashOnReplay:true,reconciledOnEntry:result.reconciled??false,mode:'LIVE_MCP_PURCHASE_AND_READ_ONLY_CHAIN_OBSERVER',passed:true};
json(outputPath,evidence);console.log(JSON.stringify(evidence));
