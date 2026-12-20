import assert from 'node:assert/strict';
import {Address,TransactionBuilder,scValToNative,type Transaction} from '@stellar/stellar-sdk';
import type {Client} from '../../contracts/src/client.ts';
import type {Quote} from '../../contracts/src/types.ts';
import {NETWORK} from '../../config/src/index.ts';

type Base={agent:string;protocolId:string;networkPassphrase:string;abi:Client;maxFeeStroops?:bigint};
export type AgentSigningIntent=Base&(
 |{kind:'purchase';vaultId:bigint;allowedServiceIds:readonly bigint[];threshold:bigint;maxPriceAtomic:bigint;expectedQuote?:Quote}
 |{kind:'refund';jobId:bigint}
);

// Inspect the complete unsigned transaction immediately before the local key signs.
// The protocol performs independent policy and refund-destination checks on chain.
export function assertAgentSigningIntent(xdr:string,intent:AgentSigningIntent):Transaction{
 assert.equal(intent.networkPassphrase,NETWORK,'AGENT_SIGNER_NETWORK_DENIED');
 const tx=TransactionBuilder.fromXDR(xdr,NETWORK) as Transaction;
 assert.equal(tx.source,intent.agent,'AGENT_SIGNER_SOURCE_DENIED');
 assert(BigInt(tx.fee)>0n&&BigInt(tx.fee)<=(intent.maxFeeStroops??2_000_000n),'AGENT_SIGNER_FEE_DENIED');
 assert.equal(tx.timeBounds?.minTime,'0','AGENT_SIGNER_TIMEBOUND_DENIED');
 assert(tx.timeBounds?.maxTime&&BigInt(tx.timeBounds.maxTime)>0n,'AGENT_SIGNER_TIMEBOUND_DENIED');
 const deadline=BigInt(tx.timeBounds!.maxTime);
 const now=BigInt(Math.floor(Date.now()/1000));
 assert(deadline>now+5n&&deadline<=now+300n,'AGENT_SIGNER_TIMEBOUND_DENIED');
 assert.equal(tx.operations.length,1,'AGENT_SIGNER_OPERATION_DENIED');
 const op=tx.operations[0];
 assert.equal(op.type,'invokeHostFunction','AGENT_SIGNER_OPERATION_DENIED');
 if(op.type!=='invokeHostFunction')throw new Error('AGENT_SIGNER_OPERATION_DENIED');
 assert(!op.source||op.source===intent.agent,'AGENT_SIGNER_OPERATION_SOURCE_DENIED');
 assert.equal(op.func.type,'hostFunctionTypeInvokeContract','AGENT_SIGNER_FUNCTION_DENIED');
 if(op.func.type!=='hostFunctionTypeInvokeContract')throw new Error('AGENT_SIGNER_FUNCTION_DENIED');
 const invocation=op.func.invokeContract;
 assert.equal(Address.fromScAddress(invocation.contractAddress).toString(),intent.protocolId,'AGENT_SIGNER_CONTRACT_DENIED');
 const method=invocation.functionName.toString();
 if(intent.kind==='refund'){
  assert.equal(method,'refund_job','AGENT_SIGNER_METHOD_DENIED');
  const expected=intent.abi.spec.funcArgsToScVals('refund_job',{id:intent.jobId});
  assert.deepEqual(invocation.args.map(value=>value.toXDR('base64')),expected.map(value=>value.toXDR('base64')),'AGENT_SIGNER_REFUND_DENIED');
  return tx;
 }
 assert.equal(method,'create_agent_job','AGENT_SIGNER_METHOD_DENIED');
 assert.equal(invocation.args.length,2,'AGENT_SIGNER_ARGS_DENIED');
 const id=scValToNative(invocation.args[0]) as bigint;
 const quote=scValToNative(invocation.args[1]) as Quote;
 assert.equal(id,intent.vaultId,'AGENT_SIGNER_VAULT_DENIED');
 assert.deepEqual(Object.keys(quote).sort(),['price','root','scope_tag','service_id','snapshot_version','template_id','threshold','valid_until'].sort(),'AGENT_SIGNER_QUOTE_DENIED');
 assert(intent.allowedServiceIds.includes(quote.service_id),'AGENT_SIGNER_SERVICE_DENIED');
 assert.equal(quote.threshold,intent.threshold,'AGENT_SIGNER_THRESHOLD_DENIED');
 assert(quote.price>0n&&quote.price<=intent.maxPriceAtomic,'AGENT_SIGNER_PRICE_DENIED');
 assert(quote.snapshot_version>0n&&[1,2].includes(quote.template_id),'AGENT_SIGNER_QUOTE_DENIED');
 assert(quote.root instanceof Uint8Array&&quote.root.length===32&&quote.scope_tag instanceof Uint8Array&&quote.scope_tag.length===32,'AGENT_SIGNER_QUOTE_DENIED');
 assert.equal(String(quote.valid_until),tx.timeBounds?.maxTime,'AGENT_SIGNER_TIMEBOUND_DENIED');
 const expected=intent.abi.spec.funcArgsToScVals('create_agent_job',{id:intent.vaultId,quote:intent.expectedQuote??quote});
 assert.deepEqual(invocation.args.map(value=>value.toXDR('base64')),expected.map(value=>value.toXDR('base64')),'AGENT_SIGNER_QUOTE_DENIED');
 return tx;
}
