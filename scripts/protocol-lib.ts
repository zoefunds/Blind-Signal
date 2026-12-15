import { readFileSync } from 'node:fs';
import { Client } from '../packages/contracts/src/client.js';
import { Contract, Keypair, rpc } from '@stellar/stellar-sdk';
import { build, submit, server, NETWORK, RPC_URL, identity, horizon } from './testnet-lib.mjs';
export const deployment=JSON.parse(readFileSync('deployments/testnet.json','utf8'));
export const abi=new Client({contractId:deployment.protocolId,networkPassphrase:NETWORK,rpcUrl:RPC_URL});
export const call=(name:string,args:object={})=>new Contract(deployment.protocolId).call(name,...abi.spec.funcArgsToScVals(name,args));
export async function readChain<T>(name:string,args:object={}):Promise<T>{
  const result=await server.simulateTransaction(await build(identity('deployer'),call(name,args)));
  if(!rpc.Api.isSimulationSuccess(result))throw new Error(`${name}:${result.error}`);
  return abi.spec.funcResToNative(name,result.result!.retval) as T;
}
export async function writeChain<T>(kp:Keypair,name:string,args:object,label:string):Promise<T>{
  const result=await submit(kp,call(name,args),label);
  return abi.spec.funcResToNative(name,result.returnValue!) as T;
}
export async function ledgerNow():Promise<bigint>{
  const latest=await server.getLatestLedger();
  const response=await fetch(`${deployment.horizonUrl}/ledgers/${latest.sequence}`,{signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error('HORIZON_LEDGER_UNAVAILABLE');
  const ledger=await response.json() as {closed_at:string};
  return BigInt(Math.floor(Date.parse(ledger.closed_at)/1000));
}
