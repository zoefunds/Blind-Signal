import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {chain} from '../apps/api/src/runtime.js';

const before=await chain.getCounters();
const transport=new StdioClientTransport({command:process.execPath,args:['--import=tsx','apps/mcp/src/server.ts'],cwd:process.cwd(),env:{...process.env,BLINDSIGNAL_MCP_AGENT:'local-testnet-agent',BLINDSIGNAL_MCP_VAULT_ID:'2',BLINDSIGNAL_MCP_SERVICE_IDS:'1'} as Record<string,string>,stderr:'pipe'});
const client=new Client({name:'blindsignal-acceptance',version:'0.1.0'});
try{
  await client.connect(transport);
  const tools=await client.listTools();
  assert(tools.tools.some(t=>t.name==='agent_purchase'));
  assert(tools.tools.some(t=>t.name==='request_verified_query'));
  assert(tools.tools.some(t=>t.name==='refund_expired_query'));
  const job=await client.callTool({name:'get_job',arguments:{jobId:'10'}});
  assert(!job.isError);
  const intent={runId:'mcp-replay-job10',vaultId:'2',serviceId:'1',threshold:'500'};
  const first=await client.callTool({name:'agent_purchase',arguments:intent});
  const second=await client.callTool({name:'agent_purchase',arguments:intent});
  assert(!first.isError);assert(!second.isError);
  const result=JSON.parse((first.content[0] as {text:string}).text);
  assert.equal(result.status,'SUCCESS');assert.equal(result.jobId,'10');
  const changed=await client.callTool({name:'agent_purchase',arguments:{...intent,threshold:'1000'}});
  assert.equal(changed.isError,true);
  const changedExpected=await client.callTool({name:'request_verified_query',arguments:{...intent,expectedPriceAtomic:'5000000',expectedSnapshotVersion:'2'}});
  assert.equal(changedExpected.isError,true);
  const refunded=await client.callTool({name:'refund_expired_query',arguments:{runId:'refund-existing-job5',jobId:'5'}});
  assert(!refunded.isError);assert.equal(JSON.parse((refunded.content[0] as {text:string}).text).status,'ALREADY_REFUNDED');
  const settledRefund=await client.callTool({name:'refund_expired_query',arguments:{runId:'refund-settled-job8',jobId:'8'}});
  assert.equal(settledRefund.isError,true);
  const after=await chain.getCounters();assert.equal(after.jobs,before.jobs);
  const evidence={network:'Stellar Testnet',discoveredTools:tools.tools.map(t=>t.name),readJob:'10',reconciledJob:'10',repeatedPurchaseCalls:2,changedIntentRejected:true,changedExpectedTermsRejected:true,alreadyRefundedJob:'5',settledRefundRejected:true,jobCountBefore:String(before.jobs),jobCountAfter:String(after.jobs),passed:true};
  writeFileSync('docs/evidence/mcp-stdio.json',JSON.stringify(evidence,null,2)+'\n');
  console.log(JSON.stringify(evidence,null,2));
}finally{await client.close();}
