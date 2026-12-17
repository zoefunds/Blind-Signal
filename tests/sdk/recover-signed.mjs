import assert from 'node:assert/strict';
import {Account,Contract,Keypair,TransactionBuilder,xdr} from '@stellar/stellar-sdk';
import {BlindSignalClient} from '../../packages/sdk/src/index.ts';
import manifest from '../../deployments/testnet.json' with {type:'json'};

// Isolated RPC stub. No signed transaction leaves this process.
const source=Keypair.random();
const client=new BlindSignalClient(manifest);
client.verifyDeployment=async()=>{};
client.ledger=async()=>({sequence:42,timestamp:BigInt(Math.floor(Date.now()/1000))});
const args=client.abi.spec.funcArgsToScVals('refund_job',{id:1n});
const tx=new TransactionBuilder(new Account(source.publicKey(),'1'),{fee:'1000',networkPassphrase:manifest.networkPassphrase})
  .addOperation(new Contract(manifest.protocolId).call('refund_job',...args)).setTimeout(180).build();
tx.sign(source);
const signedXdr=tx.toXDR(),hash=Buffer.from(tx.hash()).toString('hex');
let sent=0,checks=0;
client.server.sendTransaction=async received=>{assert.equal(received.toXDR(),signedXdr);sent++;return {status:'PENDING'};};
client.server.getTransaction=async()=>({status:'SUCCESS',ledger:42,returnValue:xdr.ScVal.scvVoid()});
const confirmed=await client.recoverSigned('refund_job',hash,signedXdr,source.publicKey());
assert.equal(confirmed.status,'SUCCESS');assert.equal(sent,0);checks++;
let reads=0;
client.server.getTransaction=async()=>++reads===1?{status:'NOT_FOUND'}:{status:'SUCCESS',ledger:43,returnValue:xdr.ScVal.scvVoid()};
const resent=await client.recoverSigned('refund_job',hash,signedXdr,source.publicKey());
assert.equal(resent.status,'SUCCESS');assert.equal(sent,1);checks++;
client.server.getTransaction=async()=>({status:'NOT_FOUND'});
client.ledger=async()=>({sequence:44,timestamp:BigInt(tx.timeBounds.maxTime)});
await assert.rejects(()=>client.recoverSigned('refund_job',hash,signedXdr,source.publicKey()),/SAVED_TRANSACTION_EXPIRED/);
assert.equal(sent,1);checks++;
client.ledger=async()=>({sequence:45,timestamp:BigInt(Math.floor(Date.now()/1000))});
for(const [name,method,digest,xdrText,address] of [
  ['changed hash','refund_job','b'.repeat(64),signedXdr,source.publicKey()],
  ['wrong source','refund_job',hash,signedXdr,Keypair.random().publicKey()],
  ['wrong method','settle_job',hash,signedXdr,source.publicKey()],
]){
  await assert.rejects(()=>client.recoverSigned(method,digest,xdrText,address),/SAVED_TRANSACTION/);
  assert.equal(sent,1,`${name} did not send`);checks++;
}
const other=new TransactionBuilder(new Account(source.publicKey(),'2'),{fee:'1000',networkPassphrase:manifest.networkPassphrase})
  .addOperation(new Contract(manifest.verifierId).call('refund_job',...args)).setTimeout(180).build();
other.sign(source);
await assert.rejects(()=>client.recoverSigned('refund_job',Buffer.from(other.hash()).toString('hex'),other.toXDR(),source.publicKey()),/SAVED_TRANSACTION_OPERATION_MISMATCH/);
assert.equal(sent,1);checks++;
console.log(JSON.stringify({mode:'isolated RPC stub; no network broadcast',checks,passed:true}));
