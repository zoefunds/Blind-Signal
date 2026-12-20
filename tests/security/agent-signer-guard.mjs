import assert from 'node:assert/strict';
import {Account,Contract,Operation,TransactionBuilder} from '@stellar/stellar-sdk';
import {Client} from '../../packages/contracts/src/client.ts';
import {assertAgentSigningIntent} from '../../packages/sdk/src/constrained-agent-signer.ts';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const agent='GA3PDG56TRGTTOS7KA2N3NNAXC3IRLHCFV7R4VDN5ZHF3Y5EQL4WGNO3';
const abi=new Client({contractId:manifest.protocolId,rpcUrl:manifest.rpcUrl,networkPassphrase:manifest.networkPassphrase});
const quote={service_id:1n,snapshot_version:4n,root:Uint8Array.from({length:32},()=>1),scope_tag:Uint8Array.from({length:32},()=>2),template_id:1,threshold:500n,price:5_000_000n,valid_until:BigInt(Math.floor(Date.now()/1000)+120)};
const purchaseArgs=abi.spec.funcArgsToScVals('create_agent_job',{id:13n,quote});
const refundArgs=abi.spec.funcArgsToScVals('refund_job',{id:59n});
function build({source=agent,contract=manifest.protocolId,method='create_agent_job',args=purchaseArgs,fee='1202099',deadline=quote.valid_until,extra=false}={}){
 const tx=new TransactionBuilder(new Account(source,'100'),{fee,networkPassphrase:manifest.networkPassphrase}).addOperation(new Contract(contract).call(method,...args));
 if(extra)tx.addOperation(Operation.bumpSequence({bumpTo:'102'}));
 return tx.setTimebounds(0,Number(deadline)).build().toXDR();
}
const scope={agent,protocolId:manifest.protocolId,networkPassphrase:manifest.networkPassphrase,abi,kind:'purchase',vaultId:13n,allowedServiceIds:[1n],threshold:500n,maxPriceAtomic:5_000_000n,expectedQuote:quote};
assertAgentSigningIntent(build(),scope);
const denied=[
 ['other source',{source:manifest.readSource}],
 ['other contract',{contract:manifest.verifierId}],
 ['other method',{method:'refund_job',args:refundArgs}],
 ['other vault',{args:abi.spec.funcArgsToScVals('create_agent_job',{id:12n,quote})}],
 ['other service',{args:abi.spec.funcArgsToScVals('create_agent_job',{id:13n,quote:{...quote,service_id:2n}})}],
 ['other threshold',{args:abi.spec.funcArgsToScVals('create_agent_job',{id:13n,quote:{...quote,threshold:1000n}})}],
 ['higher price',{args:abi.spec.funcArgsToScVals('create_agent_job',{id:13n,quote:{...quote,price:5_000_001n}})}],
 ['changed root',{args:abi.spec.funcArgsToScVals('create_agent_job',{id:13n,quote:{...quote,root:Uint8Array.from({length:32},()=>3)}})}],
 ['extra operation',{extra:true}],
 ['excessive fee',{fee:'2000001'}],
 ['changed deadline',{deadline:quote.valid_until-1n}],
 ['distant deadline',{deadline:quote.valid_until+500n}],
];
for(const [name,options] of denied)assert.throws(()=>assertAgentSigningIntent(build(options),scope),/AGENT_SIGNER/,name);
const refundScope={agent,protocolId:manifest.protocolId,networkPassphrase:manifest.networkPassphrase,abi,kind:'refund',jobId:59n};
assertAgentSigningIntent(build({method:'refund_job',args:refundArgs}),refundScope);
assert.throws(()=>assertAgentSigningIntent(build({method:'refund_job',args:abi.spec.funcArgsToScVals('refund_job',{id:58n})}),refundScope),/AGENT_SIGNER_REFUND_DENIED/);
assert.throws(()=>assertAgentSigningIntent(build(),{...scope,networkPassphrase:'Public Global Stellar Network ; September 2015'}),/AGENT_SIGNER_NETWORK_DENIED/);
console.log(JSON.stringify({validPurchase:true,validRefund:true,denied:denied.map(([name])=>name).concat(['other refund job','wrong network']),signatures:0,broadcasts:0,passed:true}));
