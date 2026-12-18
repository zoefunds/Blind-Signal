import assert from 'node:assert/strict';
import {Address,TransactionBuilder} from '@stellar/stellar-sdk';

export function assertDemoPurchaseIntent(xdr,{buyer,protocolId,networkPassphrase,quote,abi,maxFeeStroops=2_000_000n}){
  const tx=TransactionBuilder.fromXDR(xdr,networkPassphrase);
  assert.equal(tx.source,buyer,'DEMO_SIGNER_SOURCE_DENIED');
  assert(BigInt(tx.fee)>0n&&BigInt(tx.fee)<=maxFeeStroops,'DEMO_SIGNER_FEE_DENIED');
  assert.equal(tx.timeBounds?.minTime,'0','DEMO_SIGNER_TIMEBOUND_DENIED');
  assert.equal(tx.timeBounds?.maxTime,String(quote.valid_until),'DEMO_SIGNER_TIMEBOUND_DENIED');
  assert.equal(tx.operations?.length,1,'DEMO_SIGNER_OPERATION_DENIED');
  const op=tx.operations[0];
  assert.equal(op.type,'invokeHostFunction','DEMO_SIGNER_OPERATION_DENIED');
  assert(!op.source||op.source===buyer,'DEMO_SIGNER_OPERATION_SOURCE_DENIED');
  assert.equal(op.func.type,'hostFunctionTypeInvokeContract','DEMO_SIGNER_FUNCTION_DENIED');
  const invocation=op.func.invokeContract;
  assert.equal(Address.fromScAddress(invocation.contractAddress).toString(),protocolId,'DEMO_SIGNER_CONTRACT_DENIED');
  assert.equal(invocation.functionName.toString(),'create_direct_job','DEMO_SIGNER_METHOD_DENIED');
  const expected=abi.spec.funcArgsToScVals('create_direct_job',{buyer,quote});
  assert.deepEqual(invocation.args.map(value=>value.toXDR('base64')),expected.map(value=>value.toXDR('base64')),'DEMO_SIGNER_QUOTE_DENIED');
  return tx;
}
