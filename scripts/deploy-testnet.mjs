import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {network,NETWORK,RPC_URL,SAC,USDC} from './testnet-lib.mjs';

const root=resolve(import.meta.dirname,'..');
if(existsSync(resolve(root,'deployments/testnet.json')))throw new Error('EXISTING_TESTNET_DEPLOYMENT: run pnpm verify:deployment; never overwrite a live manifest');
if(process.env.BLINDSIGNAL_DEPLOY_CONFIRM!=='I_AUTHORIZE_STELLAR_TESTNET_DEPLOYMENT')throw new Error('EXPLICIT_TESTNET_DEPLOYER_AUTHORIZATION_REQUIRED');
if(NETWORK!=='Test SDF Network ; September 2015'||RPC_URL!=='https://soroban-testnet.stellar.org'||SAC!==USDC.contractId(NETWORK))throw new Error('TESTNET_ASSET_OR_NETWORK_MISMATCH');
await network();
for(const args of [
  ['artifacts:verify'],
  ['contracts:build'],
]){
  const result=spawnSync('pnpm',args,{cwd:root,stdio:'inherit'});
  if(result.error)throw result.error;
  if(result.status!==0)process.exit(result.status??1);
}
for(const script of ['deploy-verifier.mjs','deploy-protocol.mjs']){
  const result=spawnSync(process.execPath,[resolve(root,'scripts',script)],{cwd:root,stdio:'inherit'});
  if(result.error)throw result.error;
  if(result.status!==0)process.exit(result.status??1);
}
console.log('Testnet verifier and protocol deployed; run pnpm verify:deployment before seeding.');
