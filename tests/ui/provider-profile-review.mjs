import assert from 'node:assert/strict';
import {Account,Contract,Keypair,TransactionBuilder,nativeToScVal,scValToNative} from '@stellar/stellar-sdk';
import {providerProfileReview,providerProfileSignedArgs} from '../../apps/web/lib/provider-profile-review.ts';
import manifest from '../../deployments/testnet.json' with {type:'json'};

// Offline transaction encoding only: no signature, RPC, broadcast or private key output.
const address=Keypair.random().publicKey(),hash=Buffer.alloc(32,17);
for(const method of ['register_provider','update_provider']){
  const args={provider:address,metadata_hash:hash,...(method==='update_provider'?{active:false}:{})};
  const values=[nativeToScVal(address,{type:'address'}),nativeToScVal(hash),...(method==='update_provider'?[nativeToScVal(false)]:[])];
  const tx=new TransactionBuilder(new Account(address,'0'),{fee:'100',networkPassphrase:manifest.networkPassphrase})
    .addOperation(new Contract(manifest.protocolId).call(method,...values)).setTimeout(60).build();
  const restored=TransactionBuilder.fromXDR(tx.toXDR(),manifest.networkPassphrase);
  const decoded=restored.operations[0].func.invokeContract.args.map(scValToNative);
  const rows=providerProfileReview(method,args);
  assert.deepEqual(providerProfileReview(method,providerProfileSignedArgs(method,decoded)),rows);
  assert.deepEqual(rows[0],['Provider',address]);
  assert.deepEqual(rows[1],['Public profile hash','11'.repeat(32)]);
  if(method==='update_provider')assert.deepEqual(rows[2],['Provider availability','Inactive']);
  for(const invalid of [{...args,provider:''},{...args,metadata_hash:new Uint8Array(31)},{...args,metadata_hash:'11'.repeat(32)}])assert.throws(()=>providerProfileReview(method,invalid));
  assert.throws(()=>providerProfileSignedArgs(method,[]));
}
assert.throws(()=>providerProfileReview('update_provider',{provider:address,metadata_hash:hash,active:'false'}));
assert.deepEqual(providerProfileReview('refund_job',{}),[]);
assert.equal(providerProfileSignedArgs('refund_job',[1n]),null);
console.log(JSON.stringify({offlineXdrRoundtrip:true,registration:true,update:true,malformedInputsRejected:true,signatures:0,broadcasts:0,passed:true}));
