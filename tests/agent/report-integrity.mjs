import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {BlindSignalClient} from '../../packages/sdk/src/index.ts';
import {assertAgentRunCompletion} from '../../packages/agent/src/report-integrity.ts';
import {deployment} from '../../scripts/protocol-lib.js';

// Read-only checks against an actual confirmed Testnet purchase and settled job.
const evidence=JSON.parse(readFileSync('docs/evidence/typed-agent-run-2026-12-20.json','utf8'));
const trace=JSON.parse(readFileSync(`docs/evidence/agent-run-${evidence.runId}.json`,'utf8')).trace;
const chain=new BlindSignalClient(deployment);
const job=await chain.getJob(BigInt(evidence.jobId));
const transaction=await chain.server.getTransaction(evidence.agentFundingHash);
assert.equal(transaction.status,'SUCCESS');
const base={objective:evidence.objective,runCreatedAt:new Date(Number(job.terms.created_at-10n)*1000),vaultId:evidence.vaultId,agent:evidence.agent,job,trace,transactionXdr:transaction.envelopeXdr.toXDR('base64'),transactionJobId:chain.abi.spec.funcResToNative('create_agent_job',transaction.returnValue),protocolId:deployment.protocolId,networkPassphrase:deployment.networkPassphrase};
assertAgentRunCompletion(base);
let denied=0;
const reject=(change,code)=>{assert.throws(()=>assertAgentRunCompletion({...base,...change}),error=>error.message===code);denied++;};
reject({trace:trace.filter(event=>event.stage!=='SUBMITTED')},'AGENT_TERMINAL_TRACE_MISMATCH');
reject({trace:trace.map(event=>event.stage==='FUNDED'?{...event,hash:'0'.repeat(64)}:event)},'AGENT_TERMINAL_TRACE_MISMATCH');
reject({trace:trace.map(event=>event.stage==='ANSWER_CONFIRMED'?{...event,answer:true}:event)},'AGENT_TERMINAL_TRACE_MISMATCH');
reject({objective:{...evidence.objective,scopeTag:'0'.repeat(64)}},'AGENT_TERMINAL_OBJECTIVE_MISMATCH');
reject({objective:{...evidence.objective,threshold:'500'}},'AGENT_TERMINAL_OBJECTIVE_MISMATCH');
reject({objective:{...evidence.objective,maxPriceAtomic:'4999999'}},'AGENT_TERMINAL_OBJECTIVE_MISMATCH');
reject({objective:{...evidence.objective,allowedServiceIds:['2']}},'AGENT_TERMINAL_OBJECTIVE_MISMATCH');
reject({runCreatedAt:new Date(Number(job.terms.created_at+1n)*1000)},'AGENT_TERMINAL_OBJECTIVE_MISMATCH');
reject({transactionJobId:999n},'AGENT_TERMINAL_TRANSACTION_MISMATCH');
reject({transactionXdr:'not-xdr'},'AGENT_TERMINAL_TRANSACTION_MISMATCH');
console.log(JSON.stringify({network:'Stellar Testnet',realJobId:evidence.jobId,realFundingHash:evidence.agentFundingHash,validReportAccepted:true,forgedReportsDenied:denied,signatures:0,broadcasts:0,passed:true}));
