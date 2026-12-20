import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {identity,json,horizon,USDC} from './testnet-lib.mjs';
import {writeChain,ledgerNow,deployment} from './protocol-lib.js';

const evidencePath='docs/evidence/mcp-refund-live.json';
const prior=existsSync(evidencePath)?JSON.parse(readFileSync(evidencePath,'utf8')):null;
const buyer=identity('buyer');
const chain=new BlindSignalClient(deployment);
await chain.verifyDeployment();
const countersBefore=await chain.getCounters();
const balance=async()=>{
 const account=await horizon.loadAccount(buyer.publicKey());
 const line=account.balances.find((b:any)=>b.asset_code==='USDC'&&b.asset_issuer===USDC.getIssuer());
 assert(line,'official Testnet USDC trustline missing');
 return BigInt(line.balance.replace('.','').padEnd(8,'0'));
};
const before=prior?BigInt(prior.buyerBeforeAtomic):await balance();
const quote=await chain.quote(3n,500n);
assert.equal(quote.price,5_000_000n);
const {expiresAt,fee,payout,asOfLedger,...terms}=quote;
const jobId=await writeChain<bigint>(buyer,'create_direct_job',{buyer:buyer.publicKey(),quote:terms},'mcp-refund-live-fund');
const funding=JSON.parse(readFileSync('docs/evidence/mcp-refund-live-fund.json','utf8'));
const funded=await chain.getJob(jobId);
assert.equal(funded.terms.buyer,buyer.publicKey());
assert.equal(funded.terms.price,5_000_000n);
assert.equal(funded.terms.service_id,3n);
const afterFund=prior?BigInt(prior.buyerAfterFundAtomic):await balance();
if(!prior)assert.equal(before-afterFund,5_000_000n);
json(evidencePath,{network:'Stellar Testnet',deploymentId:deployment.deploymentId,asset:deployment.asset,issuer:USDC.getIssuer(),buyer:buyer.publicKey(),jobId:String(jobId),fundingHash:funding.hash,fundingLedger:funding.ledger,buyerBeforeAtomic:String(before),buyerAfterFundAtomic:String(afterFund),priceAtomic:'5000000',stage:'FUNDED_WAITING_EXPIRY'});

while(await ledgerNow()<funded.terms.expires_at)await new Promise(resolve=>setTimeout(resolve,3000));
const transport=new StdioClientTransport({command:process.execPath,args:['--import=tsx','apps/mcp/src/server.ts'],cwd:process.cwd(),env:{...process.env,BLINDSIGNAL_MCP_AGENT:'local-testnet-agent',BLINDSIGNAL_MCP_VAULT_ID:'10',BLINDSIGNAL_MCP_SERVICE_IDS:'1'} as Record<string,string>,stderr:'pipe'});
const mcp=new Client({name:'blindsignal-refund-live',version:'0.1.0'});
let refund:{status:string;hash?:string;jobId?:string};
try{
 await mcp.connect(transport);
 for(let attempt=0;attempt<20;attempt++){
  const response=await mcp.callTool({name:'refund_expired_query',arguments:{runId:'mcp-refund-live-job',jobId:String(jobId)}});
  if(response.isError)throw new Error(`MCP_REFUND_ERROR:${JSON.stringify(response.content)}`);
  refund=JSON.parse((response.content[0] as {text:string}).text);
  if(refund.status!=='PENDING')break;
  await new Promise(resolve=>setTimeout(resolve,3000));
 }
}finally{await mcp.close();}
assert.equal(refund!.status,'SUCCESS');assert(refund!.hash);
const tx=await chain.server.getTransaction(refund!.hash);
assert.equal(tx.status,'SUCCESS');
const terminal=await chain.getJob(jobId);assert.equal(terminal.status,3);
const afterRefund=await balance();assert.equal(afterRefund-afterFund,5_000_000n);
const countersAfter=await chain.getCounters();
assert.equal(countersAfter.jobs,prior?countersBefore.jobs:countersBefore.jobs+1n);
if(prior){assert.equal(funding.hash,prior.fundingHash);assert.equal(refund!.hash,prior.refundHash);}
const evidence={network:'Stellar Testnet',deploymentId:deployment.deploymentId,asset:deployment.asset,issuer:USDC.getIssuer(),buyer:buyer.publicKey(),jobId:String(jobId),fundingHash:funding.hash,fundingLedger:funding.ledger,refundHash:refund!.hash,refundLedger:tx.ledger,buyerBeforeAtomic:String(before),buyerAfterFundAtomic:String(afterFund),buyerAfterRefundAtomic:String(afterRefund),priceAtomic:'5000000',terminalStatus:terminal.status,replayJobCountBefore:prior?String(countersBefore.jobs):null,replayJobCountAfter:prior?String(countersAfter.jobs):null,sameHashesReconciled:!!prior,passed:true};
json(evidencePath,evidence);
console.log(JSON.stringify(evidence));
