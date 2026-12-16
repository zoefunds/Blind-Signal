import {createHash} from 'node:crypto';
import postgres from 'postgres';
import {indexOnce} from '../apps/indexer/src/index.js';
import {deployment} from '../apps/api/src/runtime.js';

const url=process.env.DATABASE_URL;
if(!url||new URL(url).pathname!=='/blindsignal_acceptance_b03')throw new Error('ISOLATED_ACCEPTANCE_DATABASE_REQUIRED');
const sql=postgres(url,{max:3,prepare:false});
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function snapshot(){
  const events=await sql`SELECT id,tx_hash,ledger,data FROM chain_events WHERE deployment_id=${deployment.deploymentId} ORDER BY id`;
  const objects=await sql`SELECT kind,id,data FROM chain_objects WHERE deployment_id=${deployment.deploymentId} ORDER BY kind,id`;
  const proofs=await sql`SELECT job_id,digest,bundle,tx_hash FROM proof_bundles WHERE deployment_id=${deployment.deploymentId} ORDER BY job_id`;
  const job10=objects.find(o=>o.kind==='job'&&o.id==='10');
  if(!job10||job10.data.status!==2)throw new Error('JOB_10_RECEIPT_MISSING');
  const job10Events=events.filter(e=>e.data?.name==='Changed'&&e.data?.data?.id==='10');
  if(job10Events.length!==2||!proofs.some(p=>p.job_id==='10'))throw new Error('JOB_10_EVIDENCE_INCOMPLETE');
  return {events:events.length,objects:objects.length,proofs:proofs.length,job10Events:job10Events.length,
    eventDigest:hash(events),objectDigest:hash(objects),proofDigest:hash(proofs),receiptDigest:hash({job:job10.data,events:job10Events,proof:proofs.find(p=>p.job_id==='10')})};
}

try{
  const before=await snapshot();
  const [saved]=await sql`SELECT cursor,coverage_gap FROM indexer_cursors WHERE deployment_id=${deployment.deploymentId}`;
  if(!saved?.cursor||saved.coverage_gap)throw new Error('VALID_SAVED_CURSOR_REQUIRED');
  await sql`UPDATE indexer_cursors SET cursor=NULL,ledger=${deployment.deploymentLedger-1},coverage_gap=false WHERE deployment_id=${deployment.deploymentId}`;
  const replay=[];
  for(let batch=0;batch<50;batch++){
    const result=await indexOnce(sql);
    replay.push(result);
    if(result.coverageGap)throw new Error('INDEX_COVERAGE_GAP');
    if(!result.backlog)break;
    if(batch===49)throw new Error('INDEX_REPLAY_BATCH_LIMIT');
  }
  const afterReplay=await snapshot();
  if(JSON.stringify(before)!==JSON.stringify(afterReplay))throw new Error('REPLAY_CHANGED_INDEXED_STATE');
  const restart=await indexOnce(sql);
  const afterRestart=await snapshot();
  if(restart.events!==0||JSON.stringify(before)!==JSON.stringify(afterRestart))throw new Error('CURSOR_RESTART_CHANGED_INDEXED_STATE');
  if(restart.coverageGap)throw new Error('INDEX_COVERAGE_GAP');
  console.log(JSON.stringify({deploymentId:deployment.deploymentId,network:'Stellar Testnet',before,replay,restart,passed:true},null,2));
}finally{await sql.end();}
