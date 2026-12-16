import assert from 'node:assert/strict';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {deployment} from './protocol-lib.js';
import {json} from './testnet-lib.mjs';

const client=new BlindSignalClient(deployment);
await client.verifyDeployment();
const vaultId=4n,serviceId=1n,threshold=500n;
const beforeVault=await client.getVault(vaultId);
const beforeCounters=await client.getCounters();
assert.equal(beforeVault.gross_reserved_ever,beforeVault.gross_cap);
assert(beforeVault.available>0n);
const {expiresAt,fee,payout,asOfLedger,...quote}=await client.quote(serviceId,threshold);
let error='';
try{await client.buildMutation('create_agent_job',{id:vaultId,quote},beforeVault.agent);}catch(cause){error=String(cause);}
assert.match(error,/Error\(Contract, #18\)/,'contract must reject gross cap');
const afterVault=await client.getVault(vaultId);
const afterCounters=await client.getCounters();
assert.deepEqual(afterVault,beforeVault);
assert.equal(afterCounters.jobs,beforeCounters.jobs);
const evidence={network:'Stellar Testnet',vaultId:String(vaultId),serviceId:String(serviceId),threshold:String(threshold),availableAtomic:String(beforeVault.available),grossReservedAtomic:String(beforeVault.gross_reserved_ever),grossCapAtomic:String(beforeVault.gross_cap),contractError:'GrossCap #18',jobsBefore:String(beforeCounters.jobs),jobsAfter:String(afterCounters.jobs),vaultUnchanged:true,passed:true};
json('docs/evidence/agent-cumulative-cap.json',evidence);
console.log(JSON.stringify(evidence));
