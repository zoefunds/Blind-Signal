import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {chromium} from '@playwright/test';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {identity,json} from './testnet-lib.mjs';
import {writeChain,ledgerNow,deployment} from './protocol-lib.js';

const evidencePath='docs/evidence/mcp-request-live.json';
const prior=existsSync(evidencePath)?JSON.parse(readFileSync(evidencePath,'utf8')):null;
const owner=identity('buyer'),agent=identity('agent');
const chain=new BlindSignalClient(deployment);
await chain.verifyDeployment();
const countersBefore=await chain.getCounters();
const quote=await chain.quote(1n,500n);
assert.equal(quote.price,5_000_000n);
const vaultId=await writeChain<bigint>(owner,'create_vault',{owner:owner.publicKey(),params:{agent:agent.publicKey(),allowed:[1n],per_job_max:5_000_000n,gross_cap:5_000_000n,expires_at:(await ledgerNow())+3600n,deposit:5_000_000n}},'mcp-request-live-vault');
const vaultTx=JSON.parse(readFileSync('docs/evidence/mcp-request-live-vault.json','utf8'));
const expectedVersion=prior?String(prior.expectedSnapshotVersion):String(quote.snapshot_version);
const transport=new StdioClientTransport({command:process.execPath,args:['--import=tsx','apps/mcp/src/server.ts'],cwd:process.cwd(),env:{...process.env,BLINDSIGNAL_MCP_AGENT:'local-testnet-agent',BLINDSIGNAL_MCP_VAULT_ID:String(vaultId),BLINDSIGNAL_MCP_SERVICE_IDS:'1'} as Record<string,string>,stderr:'pipe'});
const mcp=new Client({name:'blindsignal-request-live',version:'0.1.0'});
const intent={runId:'mcp-request-live-job',vaultId:String(vaultId),serviceId:'1',threshold:'500',expectedPriceAtomic:'5000000',expectedSnapshotVersion:expectedVersion};
let result:{status:string;hash:string;jobId?:string};
let wrongPriceRejected=prior?.wrongPriceRejected??false,wrongSnapshotRejected=prior?.wrongSnapshotRejected??false;
try{
 await mcp.connect(transport);
 const call=async(args:Record<string,unknown>)=>mcp.callTool({name:'request_verified_query',arguments:args});
 if(!prior){
  const price=await call({...intent,runId:'mcp-request-wrong-price',expectedPriceAtomic:'4999999'});
  assert.equal(price.isError,true);assert(JSON.stringify(price.content).includes('EXPECTED_PRICE_CHANGED'));wrongPriceRejected=true;
  const snapshot=await call({...intent,runId:'mcp-request-wrong-snapshot',expectedSnapshotVersion:String(BigInt(expectedVersion)+1n)});
  assert.equal(snapshot.isError,true);assert(JSON.stringify(snapshot.content).includes('EXPECTED_SNAPSHOT_CHANGED'));wrongSnapshotRejected=true;
  assert.equal((await chain.getCounters()).jobs,countersBefore.jobs);
  const v=await chain.getVault(vaultId);assert.equal(v.gross_reserved_ever,0n);
  json(evidencePath,{network:'Stellar Testnet',deploymentId:deployment.deploymentId,vaultId:String(vaultId),vaultHash:vaultTx.hash,expectedSnapshotVersion:expectedVersion,wrongPriceRejected,wrongSnapshotRejected,stage:'POLICY_GUARDS_PASSED'});
 }
 for(let attempt=0;attempt<20;attempt++){
  const response=await call(intent);
  if(response.isError)throw new Error(`MCP_REQUEST_ERROR:${JSON.stringify(response.content)}`);
  result=JSON.parse((response.content[0] as {text:string}).text);
  if(result.status!=='PENDING')break;
  await new Promise(resolve=>setTimeout(resolve,3000));
 }
 assert.equal(result!.status,'SUCCESS');assert(result!.jobId);
 const replay=await call(intent);assert(!replay.isError);
 const again=JSON.parse((replay.content[0] as {text:string}).text);
 assert.equal(again.hash,result!.hash);assert.equal(again.jobId,result!.jobId);
}finally{await mcp.close();}
const jobId=BigInt(result!.jobId!);
json(evidencePath,{network:'Stellar Testnet',deploymentId:deployment.deploymentId,vaultId:String(vaultId),vaultHash:vaultTx.hash,expectedSnapshotVersion:expectedVersion,wrongPriceRejected,wrongSnapshotRejected,fundingHash:result!.hash,jobId:String(jobId),sameHashOnReplay:true,stage:'FUNDED_WAITING_PROOF'});
let job=await chain.getJob(jobId);
for(let attempt=0;attempt<120&&job.status===1;attempt++){
 await new Promise(resolve=>setTimeout(resolve,3000));job=await chain.getJob(jobId);
}
assert.equal(job.status,2,'provider did not settle the job before test deadline');
assert(job.proof_digest,'settled proof digest missing');
let receipt:any;
for(let attempt=0;attempt<40;attempt++){
 const response=await fetch(`https://blind-signal-api.vercel.app/v1/jobs/${jobId}/receipt`,{signal:AbortSignal.timeout(15000)});
 if(response.ok){receipt=await response.json();if(receipt.data?.transactions?.some((t:any)=>t.data?.data?.kind==='settled'))break;}
 await new Promise(resolve=>setTimeout(resolve,3000));
}
const settled=receipt?.data?.transactions?.find((t:any)=>t.data?.data?.kind==='settled');
assert(settled?.tx_hash,'indexed settlement transaction unavailable');
const settledTx=await chain.server.getTransaction(settled.tx_hash);assert.equal(settledTx.status,'SUCCESS');
const vault=await chain.getVault(vaultId);assert.equal(vault.available,0n);assert.equal(vault.pending,0n);assert.equal(vault.gross_reserved_ever,5_000_000n);
const browser=await chromium.launch({headless:true});let browserIndependentVerification=false;const pageErrors:string[]=[];
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 page.on('pageerror',error=>pageErrors.push(error.message));
 const navigation=await page.goto(`https://blind-signal.vercel.app/receipts/${jobId}`,{waitUntil:'networkidle',timeout:90000});
 assert.equal(navigation?.status(),200);
 await page.getByRole('button',{name:'Independently verify public proof'}).click();
 await page.getByText('Confirmed job state records atomic settlement').waitFor({timeout:90000});
 browserIndependentVerification=pageErrors.length===0;
}finally{await browser.close();}
assert(browserIndependentVerification,'browser public proof check failed');
const countersAfter=await chain.getCounters();assert.equal(countersAfter.jobs,prior?countersBefore.jobs:countersBefore.jobs+1n);
if(prior){assert.equal(result!.hash,prior.fundingHash);assert.equal(String(jobId),prior.jobId);}
const evidence={network:'Stellar Testnet',deploymentId:deployment.deploymentId,vaultId:String(vaultId),vaultHash:vaultTx.hash,jobId:String(jobId),fundingHash:result!.hash,settlementHash:settled.tx_hash,settlementLedger:settledTx.ledger,expectedPriceAtomic:'5000000',expectedSnapshotVersion:expectedVersion,wrongPriceRejected,wrongSnapshotRejected,sameHashOnReplay:true,answer:job.answer,proofDigest:Buffer.from(job.proof_digest).toString('hex'),vaultGrossReservedEverAtomic:String(vault.gross_reserved_ever),vaultAvailableAtomic:String(vault.available),vaultPendingAtomic:String(vault.pending),browserIndependentVerification,pageErrors,replayJobCountBefore:prior?String(countersBefore.jobs):null,replayJobCountAfter:prior?String(countersAfter.jobs):null,passed:true};
json(evidencePath,evidence);
console.log(JSON.stringify(evidence));
