import assert from 'node:assert/strict';
import {Account,Address,Contract,TransactionBuilder,rpc,scValToNative} from '@stellar/stellar-sdk';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {deployment} from './protocol-lib.js';
import {identity,json,SAC} from './testnet-lib.mjs';

const path='docs/evidence/accounting-invariant.json';
const client=new BlindSignalClient(deployment);
await client.verifyDeployment();
const source=identity('buyer').publicKey();
const samples=[];
for(let index=0;index<3;index++){
  const ledger=await client.ledger();
  const accounting=await client.getAccounting();
  const account=await client.server.getAccount(source);
  const transaction=new TransactionBuilder(new Account(source,account.sequenceNumber()),{fee:'1000',networkPassphrase:deployment.networkPassphrase})
    .addOperation(new Contract(SAC).call('balance',Address.fromString(deployment.protocolId).toScVal()))
    .setTimeout(180).build();
  const simulation=await client.server.simulateTransaction(transaction);
  assert(rpc.Api.isSimulationSuccess(simulation));
  const balance=scValToNative(simulation.result.retval) as bigint;
  const liabilities=accounting.available+accounting.pending;
  assert(accounting.available>=0n&&accounting.pending>=0n);
  assert(balance>=liabilities,'protocol SAC balance must cover all liabilities');
  samples.push({ledger:ledger.sequence,availableAtomic:String(accounting.available),pendingAtomic:String(accounting.pending),liabilitiesAtomic:String(liabilities),sacBalanceAtomic:String(balance),surplusAtomic:String(balance-liabilities)});
  if(index<2)await new Promise(resolve=>setTimeout(resolve,5000));
}
const evidence={network:'Stellar Testnet',protocolId:deployment.protocolId,assetContractId:SAC,samples,nativePropertyTest:'cargo +stable test --manifest-path contracts/Cargo.toml --locked interleaved_accounting_sequences_never_exceed_sac_balance',propertySeeds:[1,17,4271,65537],roundsPerSeed:12,liveConcurrentEvidence:'docs/evidence/agent-competing-cap.json',passed:true};
json(path,evidence);
console.log(JSON.stringify(evidence));
