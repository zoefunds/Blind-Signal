import {existsSync,mkdirSync,readFileSync,writeFileSync,renameSync,rmdirSync,openSync,writeSync,fsyncSync,closeSync} from 'node:fs';
import type {BlindSignalClient} from '../../../packages/sdk/src/index.js';
import {deployment} from '../../../apps/api/src/runtime.js';

export type PurchaseIntent={runId:string;vaultId:string;serviceId:string;threshold:string;expectedPriceAtomic?:string;expectedSnapshotVersion?:string};
type PurchaseState=PurchaseIntent&{deploymentId:string;status:'PLANNING'|'SUBMITTED'|'FUNDED'|'FAILED';hash?:string;jobId?:string};
export async function agentPurchase(client:BlindSignalClient,intent:PurchaseIntent,agentAddress:string){
  if(!/^[A-Za-z0-9_-]{1,64}$/.test(intent.runId))throw new Error('RUN_ID_INVALID');
  const dir='private/mcp-runs';mkdirSync(dir,{recursive:true,mode:0o700});
  const statePath=`${dir}/${intent.runId}.json`,lockPath=`${dir}/${intent.runId}.lock`;
  mkdirSync(lockPath,{mode:0o700});
  try{
    let state:PurchaseState=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')):{...intent,deploymentId:deployment.deploymentId,status:'PLANNING'};
    if(state.deploymentId!==deployment.deploymentId||state.vaultId!==intent.vaultId||state.serviceId!==intent.serviceId||state.threshold!==intent.threshold||state.expectedPriceAtomic!==intent.expectedPriceAtomic||state.expectedSnapshotVersion!==intent.expectedSnapshotVersion)throw new Error('RUN_ID_BOUND_TO_OTHER_INTENT');
    function save(){const tmp=`${statePath}.tmp`,fd=openSync(tmp,'w',0o600);try{writeSync(fd,JSON.stringify(state));fsyncSync(fd);}finally{closeSync(fd);}renameSync(tmp,statePath);}
    await client.verifyDeployment();
    if(state.hash){
      const tx=await client.server.getTransaction(state.hash);
      if(tx.status==='FAILED'){state.status='FAILED';save();throw new Error(`TX_FAILED:${state.hash}`);}
      if(tx.status!=='SUCCESS')return {hash:state.hash,status:'PENDING' as const,reconciliationRequired:true};
      const jobId=client.abi.spec.funcResToNative('create_agent_job',tx.returnValue!) as bigint;
      if(state.jobId&&state.jobId!==String(jobId))throw new Error('RUN_JOB_ID_MISMATCH');
      state.jobId=String(jobId);state.status='FUNDED';save();
      return {hash:state.hash,status:'SUCCESS' as const,jobId:String(jobId),reconciled:true};
    }
    const id=BigInt(intent.vaultId),serviceId=BigInt(intent.serviceId),threshold=BigInt(intent.threshold);
    const [vault,service,ledger]=await Promise.all([client.getVault(id),client.getService(serviceId),client.ledger()]);
    if(vault.agent!==agentAddress||vault.revoked||vault.expires_at<=ledger.timestamp||!vault.allowed.includes(serviceId)||!service.active||!service.terms.thresholds.includes(threshold)||service.terms.price>vault.per_job_max||service.terms.price>vault.available||vault.gross_reserved_ever+service.terms.price>vault.gross_cap)throw new Error('AGENT_POLICY_DENIED');
    const quote=await client.quote(serviceId,threshold);
    if(intent.expectedPriceAtomic!==undefined&&quote.price!==BigInt(intent.expectedPriceAtomic))throw new Error('EXPECTED_PRICE_CHANGED');
    if(intent.expectedSnapshotVersion!==undefined&&quote.snapshot_version!==BigInt(intent.expectedSnapshotVersion))throw new Error('EXPECTED_SNAPSHOT_CHANGED');
    const {expiresAt,fee,payout,asOfLedger,...terms}=quote;
    save();
    let result;
    try{result=await client.mutate<bigint>('create_agent_job',{id,quote:terms},hash=>{state.hash=hash;state.status='SUBMITTED';save();});}
    catch(error){if(!state.hash)throw error;return {hash:state.hash,status:'PENDING' as const,reconciliationRequired:true};}
    if(result.status!=='SUCCESS')return {hash:result.hash,status:'PENDING' as const,reconciliationRequired:true};
    state.jobId=String(result.result);state.status='FUNDED';save();
    return {hash:result.hash,status:'SUCCESS' as const,jobId:state.jobId,reconciled:false};
  }finally{rmdirSync(lockPath);}
}
