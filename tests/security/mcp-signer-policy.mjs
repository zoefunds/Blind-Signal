import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync,readdirSync} from 'node:fs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {BlindSignalClient} from '../../packages/sdk/src/index.ts';
import {json} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const missing=spawnSync(process.execPath,['--import=tsx','apps/mcp/src/server.ts'],{cwd:process.cwd(),env:{...process.env,BLINDSIGNAL_MCP_AGENT:'local-testnet-agent',BLINDSIGNAL_MCP_VAULT_ID:'',BLINDSIGNAL_MCP_SERVICE_IDS:''},encoding:'utf8',timeout:15000});
assert.notEqual(missing.status,0);
assert.match(missing.stderr,/MCP_LOCAL_AGENT_POLICY_REQUIRED/);
const chain=new BlindSignalClient(manifest);
const before=(await chain.getCounters()).jobs;
const runFiles=()=>existsSync('private/mcp-runs')?readdirSync('private/mcp-runs').sort():[];
const filesBefore=runFiles();
const transport=new StdioClientTransport({command:process.execPath,args:['--import=tsx','apps/mcp/src/server.ts'],cwd:process.cwd(),env:{...process.env,BLINDSIGNAL_MCP_AGENT:'local-testnet-agent',BLINDSIGNAL_MCP_VAULT_ID:'13',BLINDSIGNAL_MCP_SERVICE_IDS:'1'},stderr:'pipe'});
const client=new Client({name:'blindsignal-signer-policy-check',version:'0.1.0'});
try{
 await client.connect(transport);
 const listed=await client.listTools();
 assert(listed.tools.some(tool=>tool.name==='agent_purchase'));
 for(const [name,args] of [
  ['other vault',{runId:'signer-policy-other-vault',vaultId:'12',serviceId:'1',threshold:'500'}],
  ['other service',{runId:'signer-policy-other-service',vaultId:'13',serviceId:'2',threshold:'500'}],
 ]){
  const response=await client.callTool({name:'agent_purchase',arguments:args});
  assert.equal(response.isError,true,name);
  assert.match(JSON.stringify(response.content),/MCP_LOCAL_AGENT_POLICY_DENIED/,name);
 }
}finally{await client.close();}
assert.equal((await chain.getCounters()).jobs,before);
assert.deepEqual(runFiles(),filesBefore);
const evidence={network:'Stellar Testnet',configuredVaultId:'13',configuredServiceIds:['1'],missingLocalPolicyRejected:true,otherVaultRejected:true,otherServiceRejected:true,jobCountBefore:String(before),jobCountAfter:String(before),newDurablePurchaseIntents:0,signatures:0,broadcasts:0,scope:'LIVE_MCP_TOOL_DISCOVERY_AND_PRE_SIGN_DENIALS',passed:true};
json('docs/evidence/agent-signer-boundary-2026-12-20.json',evidence);console.log(JSON.stringify(evidence));
