import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {z} from 'zod';
import {readFileSync} from 'node:fs';
import {BlindSignalClient,hex} from '../../../packages/sdk/src/index.ts';
import {assertAgentSigningIntent} from '../../../packages/sdk/src/constrained-agent-signer.ts';
import {wire} from '../../../packages/schemas/src/index.ts';
import {identity} from '../../../scripts/testnet-lib.mjs';
import {agentPurchase} from './purchase.js';
import {refundExpiredQuery} from './refund.js';
import {Id,Atomic} from '../../../packages/schemas/src/index.js';
const manifest=JSON.parse(readFileSync('deployments/testnet.json','utf8'));
const key=process.env.BLINDSIGNAL_MCP_AGENT==='local-testnet-agent'?identity('agent'):null;
const localVault=process.env.BLINDSIGNAL_MCP_VAULT_ID;
const localServices=process.env.BLINDSIGNAL_MCP_SERVICE_IDS?.split(',')??[];
if(key&&(!localVault||!/^[1-9][0-9]*$/.test(localVault)||localServices.length===0||localServices.some(id=>!/^[1-9][0-9]*$/.test(id))||new Set(localServices).size!==localServices.length))throw new Error('MCP_LOCAL_AGENT_POLICY_REQUIRED: set BLINDSIGNAL_MCP_VAULT_ID and BLINDSIGNAL_MCP_SERVICE_IDS');
const client=new BlindSignalClient(manifest);
function scopedClient(intent:{kind:'purchase';vaultId:bigint;serviceId:bigint;threshold:bigint;maxPriceAtomic:bigint}|{kind:'refund';jobId:bigint}){
 if(!key||!localVault)throw new Error('MCP_LOCAL_SIGNER_UNAVAILABLE');
 if(intent.kind==='purchase'&&(intent.vaultId!==BigInt(localVault)||!localServices.includes(String(intent.serviceId))))throw new Error('MCP_LOCAL_AGENT_POLICY_DENIED');
 const signer={publicKey:key.publicKey(),networkPassphrase:manifest.networkPassphrase,signTransaction:async(xdr:string)=>{
  const tx=assertAgentSigningIntent(xdr,{agent:key.publicKey(),protocolId:manifest.protocolId,networkPassphrase:manifest.networkPassphrase,abi:client.abi,...(intent.kind==='purchase'?{kind:'purchase' as const,vaultId:intent.vaultId,allowedServiceIds:localServices.map(BigInt),threshold:intent.threshold,maxPriceAtomic:intent.maxPriceAtomic}:{kind:'refund' as const,jobId:intent.jobId})});
  tx.sign(key);return tx.toXDR();
 }};
 return new BlindSignalClient(manifest,signer);
}
const server=new McpServer({name:'blindsignal-testnet',version:'0.1.0'});
const output=(value:unknown)=>({content:[{type:'text' as const,text:JSON.stringify(wire(value))}]});
const fieldHex=z.string().regex(/^[0-9a-f]{64}$/);
server.registerTool('network_status',{description:'Inspect the exact Stellar Testnet deployment and authoritative contract configuration.',inputSchema:z.object({})},async()=>output({deploymentId:manifest.deploymentId,network:'testnet',config:await client.verifyDeployment()}));
server.registerTool('list_services',{description:'Discover registered threshold services from the Stellar Testnet contract.',inputSchema:z.object({})},async()=>output(await client.listServices()));
server.registerTool('get_service',{description:'Read a service and current snapshot directly from the contract.',inputSchema:z.object({serviceId:z.string().regex(/^[1-9][0-9]*$/)})},async({serviceId})=>{const service=await client.getService(BigInt(serviceId));return output({service,snapshot:service.latest?await client.getSnapshot(BigInt(serviceId),service.latest):null});});
server.registerTool('quote',{description:'Get the latest authoritative query quote with price, fee, and expiry. No funds move.',inputSchema:z.object({serviceId:z.string().regex(/^[1-9][0-9]*$/),threshold:z.string().regex(/^[1-9][0-9]*$/)})},async({serviceId,threshold})=>output(await client.quote(BigInt(serviceId),BigInt(threshold))));
server.registerTool('get_job',{description:'Read confirmed job state and answer directly from the contract.',inputSchema:z.object({jobId:z.string().regex(/^[1-9][0-9]*$/)})},async({jobId})=>output(await client.getJob(BigInt(jobId))));
server.registerTool('verify_receipt',{description:'Check the Testnet deployment and terminal job state; public proof bundle verification is available in the web receipt.',inputSchema:z.object({jobId:z.string().regex(/^[1-9][0-9]*$/)})},async({jobId})=>output(await client.verifyReceipt(BigInt(jobId))));
server.registerTool('get_vault',{description:'Inspect available, pending, gross lifetime allocation, allowlist and revocation.',inputSchema:z.object({vaultId:z.string().regex(/^[1-9][0-9]*$/)})},async({vaultId})=>output(await client.getVault(BigInt(vaultId))));
server.registerTool('discover_intelligence',{description:'Find fresh Testnet services matching a circuit template, exact public scope tag, approved threshold and maximum atomic price. No funds move.',inputSchema:z.strictObject({templateId:z.enum(['1','2']),scopeTag:fieldHex,threshold:Id,maxPriceAtomic:Atomic})},async({templateId,scopeTag,threshold,maxPriceAtomic})=>{
 const matches=[];for(const service of await client.listServices()){
  if(!service.active||String(service.terms.template_id)!==templateId||hex(service.scope_tag)!==scopeTag||!service.terms.thresholds.includes(BigInt(threshold))||service.terms.price>BigInt(maxPriceAtomic))continue;
  try{const quote=await client.quote(service.id,BigInt(threshold));matches.push({serviceId:service.id,quote});}catch(error){if(error instanceof Error&&['SNAPSHOT_TOO_OLD','SERVICE_INACTIVE'].includes(error.message))continue;throw error;}
 }return output({source:'AUTHORITATIVE_RPC',matches});
});
server.registerTool('get_service_quote',{description:'Read a fresh contract-compatible Testnet quote; no funds move.',inputSchema:z.strictObject({serviceId:Id,threshold:Id})},async({serviceId,threshold})=>output(await client.quote(BigInt(serviceId),BigInt(threshold))));
server.registerTool('check_agent_budget',{description:'Read an actual vault policy and its remaining lifetime gross allocation; no funds move.',inputSchema:z.strictObject({vaultId:Id})},async({vaultId})=>{const vault=await client.getVault(BigInt(vaultId));return output({source:'AUTHORITATIVE_RPC',vault,remainingGross:vault.gross_cap-vault.gross_reserved_ever});});
server.registerTool('get_proof_status',{description:'Read authoritative on-chain job status. Provider telemetry is not proof of settlement.',inputSchema:z.strictObject({jobId:Id})},async({jobId})=>{const job=await client.getJob(BigInt(jobId));return output({source:'AUTHORITATIVE_RPC',jobId,status:job.status,answer:job.status===2?job.answer:null,proofDigest:job.status===2?job.proof_digest:null});});
server.registerTool('get_verified_result',{description:'Return a result only after a Testnet contract settlement; a pending or refunded job is rejected.',inputSchema:z.strictObject({jobId:Id})},async({jobId})=>{const receipt=await client.verifyReceipt(BigInt(jobId));if(!receipt.proofVerifiedOnChain)throw new Error('JOB_NOT_SETTLED');return output({source:'AUTHORITATIVE_RPC',jobId,answer:receipt.job.answer,proofDigest:receipt.job.proof_digest,receipt});});
if(key)server.registerTool('agent_purchase',{description:'Fund one job using the dedicated local Testnet agent key and a stable run ID. Repeated calls reconcile the original signed hash; unresolved transactions never create another purchase. Contract enforces allowlist, limits, expiry and revocation.',inputSchema:z.strictObject({runId:z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),vaultId:Id,serviceId:Id,threshold:Id})},async(args)=>{
 const vault=await client.getVault(BigInt(args.vaultId));
 return output(await agentPurchase(scopedClient({kind:'purchase',vaultId:BigInt(args.vaultId),serviceId:BigInt(args.serviceId),threshold:BigInt(args.threshold),maxPriceAtomic:vault.per_job_max}),args,key.publicKey()));
});
if(key)server.registerTool('request_verified_query',{description:'Fund one policy-approved Testnet query only if its price and snapshot match the approved preview. This moves vault USDC to job escrow; use a stable run ID to reconcile any uncertain transaction.',inputSchema:z.strictObject({runId:z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),vaultId:Id,serviceId:Id,threshold:Id,expectedPriceAtomic:Atomic,expectedSnapshotVersion:Id})},async(args)=>{
 const vault=await client.getVault(BigInt(args.vaultId));
 return output(await agentPurchase(scopedClient({kind:'purchase',vaultId:BigInt(args.vaultId),serviceId:BigInt(args.serviceId),threshold:BigInt(args.threshold),maxPriceAtomic:vault.per_job_max}),args,key.publicKey()));
});
if(key)server.registerTool('refund_expired_query',{description:'Submit a Testnet refund only after expiry to the original buyer or vault stored on chain. This spends the local signer’s XLM network fee; a stable run ID reconciles an uncertain hash before any retry.',inputSchema:z.strictObject({runId:z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),jobId:Id})},async({runId,jobId})=>output(await refundExpiredQuery(scopedClient({kind:'refund',jobId:BigInt(jobId)}),runId,jobId)));
await server.connect(new StdioServerTransport());
