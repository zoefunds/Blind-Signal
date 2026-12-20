import {Address,TransactionBuilder,scValToNative,type Transaction} from '@stellar/stellar-sdk';
import type {Job,Quote} from '../../contracts/src/types.ts';
import {AgentObjective} from '../../schemas/src/index.ts';

type TraceEvent={stage:string;hash?:string;jobId?:string;answer?:boolean|null};
type Input={objective:unknown;runCreatedAt:Date;vaultId:string;agent:string;job:Job;trace:TraceEvent[];transactionXdr:string;transactionJobId:bigint;protocolId:string;networkPassphrase:string};
const invalid=(code:string):never=>{throw new Error(code);};
const sameBytes=(a:Uint8Array,b:Uint8Array)=>Buffer.from(a).equals(Buffer.from(b));

// Agent telemetry is untrusted. A completed report must correspond to one
// confirmed agent-sourced purchase made after the owner queued this objective.
export function assertAgentRunCompletion(input:Input):void{
 const parsed=AgentObjective.safeParse(input.objective);
 if(!parsed.success)return invalid('AGENT_OBJECTIVE_INVALID');
 const objective=parsed.data;
 if(objective.vaultId!==input.vaultId)return invalid('AGENT_TERMINAL_OBJECTIVE_MISMATCH');
 const submitted=input.trace.filter(event=>event.stage==='SUBMITTED');
 const funded=input.trace.filter(event=>event.stage==='FUNDED');
 const terminal=input.trace.filter(event=>event.stage==='ANSWER_CONFIRMED'||event.stage==='REFUNDED');
 if(submitted.length!==1||funded.length!==1||terminal.length!==1||
    !submitted[0].hash||funded[0].hash!==submitted[0].hash||
    funded[0].jobId!==String(input.job.terms.id)||terminal[0].jobId!==String(input.job.terms.id)||
    terminal[0].answer!==input.job.answer)return invalid('AGENT_TERMINAL_TRACE_MISMATCH');
 if(input.job.terms.funding.tag!=='Vault'||input.job.terms.funding.values[0]!==BigInt(input.vaultId)||
    input.job.terms.funding.values[2]!==input.agent||
    input.job.status!==(terminal[0].stage==='ANSWER_CONFIRMED'?2:3))return invalid('AGENT_TERMINAL_CHAIN_MISMATCH');
 if(input.job.terms.created_at<BigInt(Math.floor(input.runCreatedAt.getTime()/1000))||
    input.job.terms.template_id!==objective.templateId||
    !sameBytes(input.job.terms.scope_tag,Buffer.from(objective.scopeTag,'hex'))||
    input.job.terms.threshold!==BigInt(objective.threshold)||
    !objective.allowedServiceIds.includes(String(input.job.terms.service_id))||
    input.job.terms.price>BigInt(objective.maxPriceAtomic))return invalid('AGENT_TERMINAL_OBJECTIVE_MISMATCH');
 if(input.transactionJobId!==input.job.terms.id)return invalid('AGENT_TERMINAL_TRANSACTION_MISMATCH');
 let transaction:Transaction;
 try{transaction=TransactionBuilder.fromXDR(input.transactionXdr,input.networkPassphrase) as Transaction;}
 catch{return invalid('AGENT_TERMINAL_TRANSACTION_MISMATCH');}
 if(transaction.source!==input.agent||transaction.operations.length!==1)return invalid('AGENT_TERMINAL_TRANSACTION_MISMATCH');
 const operation=transaction.operations[0];
 if(operation.type!=='invokeHostFunction'||operation.func.type!=='hostFunctionTypeInvokeContract'||
    (operation.source&&operation.source!==input.agent))return invalid('AGENT_TERMINAL_TRANSACTION_MISMATCH');
 const call=operation.func.invokeContract;
 if(Address.fromScAddress(call.contractAddress).toString()!==input.protocolId||
    call.functionName.toString()!=='create_agent_job'||call.args.length!==2||
    scValToNative(call.args[0])!==BigInt(input.vaultId))return invalid('AGENT_TERMINAL_TRANSACTION_MISMATCH');
 const quote=scValToNative(call.args[1]) as Quote;
 if(quote.service_id!==input.job.terms.service_id||
    quote.template_id!==objective.templateId||
    quote.threshold!==BigInt(objective.threshold)||
    quote.price!==input.job.terms.price||
    quote.snapshot_version!==input.job.terms.snapshot.data.version||
    !sameBytes(quote.root,input.job.terms.snapshot.data.root)||
    !sameBytes(quote.scope_tag,input.job.terms.scope_tag))return invalid('AGENT_TERMINAL_TRANSACTION_MISMATCH');
}
