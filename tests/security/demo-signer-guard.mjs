import assert from 'node:assert/strict';
import {Account,Contract,Operation,TransactionBuilder} from '@stellar/stellar-sdk';
import {Client} from '../../packages/contracts/src/client.ts';
import {assertDemoPurchaseIntent} from '../../scripts/demo-signer-guard.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const buyer='GA4B4MIYIDM3D5YYM2O3JHJGKLF32Y6BM7DHOOGRGWAJ4VYGB7QIFBZY';
const abi=new Client({contractId:manifest.protocolId,rpcUrl:manifest.rpcUrl,networkPassphrase:manifest.networkPassphrase});
const quote={service_id:1n,snapshot_version:4n,root:Uint8Array.from({length:32},()=>1),scope_tag:Uint8Array.from({length:32},()=>2),template_id:1,threshold:500n,price:5_000_000n,valid_until:9_999_999_999n};
const args=abi.spec.funcArgsToScVals('create_direct_job',{buyer,quote});
function build({source=buyer,contract=manifest.protocolId,method='create_direct_job',invocationArgs=args,fee='1000',deadline=quote.valid_until,extra=false}={}){
  const tx=new TransactionBuilder(new Account(source,'100'),{fee,networkPassphrase:manifest.networkPassphrase}).addOperation(new Contract(contract).call(method,...invocationArgs));
  if(extra)tx.addOperation(Operation.bumpSequence({bumpTo:'102'}));
  return tx.setTimebounds(0,Number(deadline)).build().toXDR();
}
const review={buyer,protocolId:manifest.protocolId,networkPassphrase:manifest.networkPassphrase,quote,abi};
assertDemoPurchaseIntent(build(),review);
const denied=[
  ['other source',{source:manifest.readSource}],
  ['other contract',{contract:manifest.verifierId}],
  ['other method',{method:'refund_job',invocationArgs:abi.spec.funcArgsToScVals('refund_job',{id:1n})}],
  ['changed quote',{invocationArgs:abi.spec.funcArgsToScVals('create_direct_job',{buyer,quote:{...quote,price:5_000_001n}})}],
  ['extra operation',{extra:true}],
  ['excessive fee',{fee:'3000000'}],
  ['changed deadline',{deadline:quote.valid_until-1n}],
];
for(const [name,options] of denied)assert.throws(()=>assertDemoPurchaseIntent(build(options),review),/DEMO_SIGNER/,name);
console.log(JSON.stringify({validIntentAccepted:true,denied:denied.map(([name])=>name),signatures:0,broadcasts:0,passed:true}));
