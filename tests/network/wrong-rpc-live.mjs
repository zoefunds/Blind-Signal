import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {rpc} from '@stellar/stellar-sdk';
import {BlindSignalClient} from '../../packages/sdk/src/index.ts';
import {parseDeployment,NETWORK} from '../../packages/config/src/index.ts';
import deployment from '../../deployments/testnet.json' with {type:'json'};

const mainnetRpc='https://mainnet.sorobanrpc.com';
const mainnet=new rpc.Server(mainnetRpc);
const observed=await mainnet.getNetwork();
assert.notEqual(observed.passphrase,NETWORK);
assert.match(observed.passphrase,/Public Global Stellar Network/);
assert.throws(()=>parseDeployment({...deployment,rpcUrl:mainnetRpc}));

let accountReads=0,simulations=0,broadcasts=0,signatures=0;
const client=new BlindSignalClient(deployment,{
  publicKey:deployment.readSource,
  networkPassphrase:NETWORK,
  signTransaction:async()=>{signatures++;throw new Error('SIGNING_MUST_NOT_BE_REACHED');},
});
// Only the network-identification read is sourced from the live Mainnet RPC.
// All later transaction paths are trapped locally and must remain untouched.
client.server.getNetwork=()=>mainnet.getNetwork();
client.server.getAccount=async()=>{accountReads++;throw new Error('ACCOUNT_READ_MUST_NOT_BE_REACHED');};
client.server.simulateTransaction=async()=>{simulations++;throw new Error('SIMULATION_MUST_NOT_BE_REACHED');};
client.server.sendTransaction=async()=>{broadcasts++;throw new Error('BROADCAST_MUST_NOT_BE_REACHED');};
await assert.rejects(client.buildMutation('refund_job',{id:36n},deployment.readSource),/WRONG_NETWORK/);
await assert.rejects(client.mutate('refund_job',{id:36n}),/WRONG_NETWORK/);
assert.deepEqual({accountReads,simulations,broadcasts,signatures},{accountReads:0,simulations:0,broadcasts:0,signatures:0});

const evidence={scope:'READ_ONLY_MAINNET_RPC_IDENTITY_CHECK',mainnetRpc,observedPassphrase:observed.passphrase,observedProtocolVersion:observed.protocolVersion,pinnedTestnetManifestRejectsMainnetRpc:true,mutation:'refund_job',buildRejected:'WRONG_NETWORK',mutateRejected:'WRONG_NETWORK',accountReads,simulations,broadcasts,signatures,passed:true};
mkdirSync('docs/evidence/network',{recursive:true});
writeFileSync('docs/evidence/network/wrong-rpc-live.json',JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify(evidence));
