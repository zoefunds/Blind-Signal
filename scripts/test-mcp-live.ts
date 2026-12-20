import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {chain,deployment} from '../apps/api/src/runtime.js';
import {json} from './testnet-lib.mjs';

const evidencePath='docs/evidence/mcp-live-smoke.json';
const prior=existsSync(evidencePath)?JSON.parse(readFileSync(evidencePath,'utf8')):null;
const before=await chain.getCounters();
const transport=new StdioClientTransport({command:process.execPath,args:['--import=tsx','apps/mcp/src/server.ts'],cwd:process.cwd(),env:{...process.env,BLINDSIGNAL_MCP_AGENT:'local-testnet-agent',BLINDSIGNAL_MCP_VAULT_ID:'3',BLINDSIGNAL_MCP_SERVICE_IDS:'1'} as Record<string,string>,stderr:'pipe'});
const client=new Client({name:'blindsignal-live-acceptance',version:'0.1.0'});
let result:{hash:string;status:string;jobId?:string;reconciliationRequired?:boolean};
try{
  await client.connect(transport);
  const response=await client.callTool({name:'agent_purchase',arguments:{runId:'mcp-live-job11',vaultId:'3',serviceId:'1',threshold:'500'}});
  if(response.isError)throw new Error(`MCP_TOOL_ERROR:${JSON.stringify(response.content)}`);
  result=JSON.parse((response.content[0] as {text:string}).text);
}finally{await client.close();}
if(result.status!=='SUCCESS'||!result.jobId)throw new Error(`MCP_PURCHASE_RECONCILIATION_REQUIRED:${result.hash}`);
const jobId=BigInt(result.jobId);
const funded=await chain.getJob(jobId);
assert([1,2].includes(funded.status));
const after=await chain.getCounters();
if(prior)assert.equal(result.jobId,prior.jobId);
else assert.equal(after.jobs,before.jobs+1n);
const vault=await chain.getVault(3n);
assert.equal(vault.gross_reserved_ever,5_000_000n);
json(evidencePath,{...prior,network:'Stellar Testnet',deploymentId:deployment.deploymentId,runId:'mcp-live-job11',vaultId:'3',jobId:result.jobId,fundingHash:result.hash,fundingStatus:'SUCCESS',agentPolicy:{serviceId:'1',threshold:'500',grossReservedEverAtomic:String(vault.gross_reserved_ever)},jobCountBefore:prior?.jobCountBefore??String(before.jobs),jobCountAfter:prior?.jobCountAfter??String(after.jobs),replayJobCountBefore:prior?String(before.jobs):null,replayJobCountAfter:prior?String(after.jobs):null,hostedSettlement:prior?.hostedSettlement??'PENDING'});
console.log(JSON.stringify({jobId:result.jobId,fundingHash:result.hash,jobCountBefore:String(before.jobs),jobCountAfter:String(after.jobs),status:'FUNDED'}));
