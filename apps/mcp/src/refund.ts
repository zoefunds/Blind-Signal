import {existsSync,mkdirSync,readFileSync,renameSync,rmdirSync,openSync,writeSync,fsyncSync,closeSync} from 'node:fs';
import type {BlindSignalClient} from '../../../packages/sdk/src/index.js';

type RefundState={deploymentId:string;runId:string;jobId:string;hash?:string};
export async function refundExpiredQuery(client:BlindSignalClient,runId:string,jobId:string){
 if(!/^[A-Za-z0-9_-]{1,64}$/.test(runId)||!/^[1-9][0-9]{0,19}$/.test(jobId))throw new Error('INVALID_REFUND_INTENT');
 const dir='private/mcp-refunds';mkdirSync(dir,{recursive:true,mode:0o700});
 const statePath=`${dir}/${runId}.json`,lockPath=`${dir}/${runId}.lock`;
 mkdirSync(lockPath,{mode:0o700});
 try{
  const state:RefundState=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')):{deploymentId:client.deployment.deploymentId,runId,jobId};
  if(state.deploymentId!==client.deployment.deploymentId||state.runId!==runId||state.jobId!==jobId)throw new Error('RUN_ID_BOUND_TO_OTHER_INTENT');
  function save(){const tmp=`${statePath}.tmp`,fd=openSync(tmp,'w',0o600);try{writeSync(fd,JSON.stringify(state));fsyncSync(fd);}finally{closeSync(fd);}renameSync(tmp,statePath);}
  await client.verifyDeployment();
  const id=BigInt(jobId);
  if(state.hash){
   const tx=await client.server.getTransaction(state.hash);
   if(tx.status==='FAILED')throw new Error(`TX_FAILED:${state.hash}`);
   if(tx.status!=='SUCCESS')return {status:'PENDING' as const,hash:state.hash,reconciliationRequired:true};
   const job=await client.getJob(id);if(job.status!==3)throw new Error('REFUND_STATE_MISMATCH');
   return {status:'SUCCESS' as const,hash:state.hash,jobId,reconciled:true};
  }
  const job=await client.getJob(id);
  if(job.status===3)return {status:'ALREADY_REFUNDED' as const,jobId};
  if(job.status!==1)throw new Error('JOB_NOT_FUNDED');
  if((await client.ledger()).timestamp<job.terms.expires_at)throw new Error('REFUND_TOO_EARLY');
  let result;
  try{result=await client.mutate<void>('refund_job',{id},hash=>{state.hash=hash;save();});}
  catch(error){if(!state.hash)throw error;return {status:'PENDING' as const,hash:state.hash,reconciliationRequired:true};}
  if(result.status!=='SUCCESS')return {status:'PENDING' as const,hash:result.hash,reconciliationRequired:true};
  const terminal=await client.getJob(id);if(terminal.status!==3)throw new Error('REFUND_STATE_MISMATCH');
  return {status:'SUCCESS' as const,hash:result.hash,jobId,reconciled:false};
 }finally{rmdirSync(lockPath);}
}
