import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import postgres from 'postgres';
import {createApp} from '../apps/api/src/app.js';
import {chain,deployment} from '../apps/api/src/runtime.js';
import {indexOnce} from '../apps/indexer/src/index.js';
import {json} from './testnet-lib.mjs';

const url=process.env.DATABASE_URL;
if(!url||new URL(url).pathname!=='/blindsignal_acceptance_b03')throw new Error('ISOLATED_ACCEPTANCE_DATABASE_REQUIRED');
const sql=postgres(url,{max:3,prepare:false});
const app=createApp(sql);
const originalNetwork=chain.server.getNetwork;
const originalSimulation=chain.server.simulateTransaction;
const originalEvents=chain.server.getEvents;
const originalSend=chain.server.sendTransaction;
const originalAccount=chain.server.getAccount;
const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const record:Record<string,unknown>={network:'Stellar Testnet',database:'isolated local PostgreSQL acceptance database'};
let saved:any;
let sends=0;
try{
  // Refresh the dedicated database before fault injection; it may be idle between runs.
  await indexOnce(sql);
  [saved]=await sql`SELECT cursor,ledger,heartbeat,coverage_gap FROM indexer_cursors WHERE deployment_id=${deployment.deploymentId}`;
  assert(saved?.cursor&&!saved.coverage_gap,'healthy baseline cursor required');
  const beforeEvents=await sql`SELECT id,tx_hash,ledger,data FROM chain_events WHERE deployment_id=${deployment.deploymentId} ORDER BY id`;
  const beforeProofs=await sql`SELECT job_id,digest,bundle,tx_hash FROM proof_bundles WHERE deployment_id=${deployment.deploymentId} ORDER BY job_id`;
  assert(beforeEvents.length>0&&beforeProofs.length>0,'historical receipts required');
  const beforeEventIds=new Set(beforeEvents.map(x=>x.id));
  const beforeProofIds=new Set(beforeProofs.map(x=>x.job_id));
  const eventDigest=digest(beforeEvents),proofDigest=digest(beforeProofs);
  const ready=await app.inject({method:'GET',url:'/readyz'});
  assert.equal(ready.statusCode,200);

  // A reset or wrong endpoint must stop even unsigned construction before money is submitted.
  chain.server.sendTransaction=async(...args:any[])=>{sends++;return originalSend.apply(chain.server,args as any);};
  chain.server.getNetwork=async()=>({passphrase:'Public Global Stellar Network ; September 2015',protocolVersion:25}) as any;
  await assert.rejects(chain.verifyDeployment(),/WRONG_NETWORK/);
  await assert.rejects(chain.buildMutation('refund_job',{id:1n},deployment.readSource),/WRONG_NETWORK/);
  const resetReady=await app.inject({method:'GET',url:'/readyz'});
  assert.equal(resetReady.statusCode,503);
  record.wrongNetwork={readiness:resetReady.statusCode,writeRejectedBeforeSubmit:true};
  chain.server.getNetwork=originalNetwork;

  const originalConfig=chain.getConfig;
  try{
    const current=await originalConfig.call(chain);
    chain.getConfig=async()=>({...current,domain:new Uint8Array(32)}) as any;
    await assert.rejects(chain.verifyDeployment(),/DEPLOYMENT_RESET_OR_MISMATCH/);
    await assert.rejects(chain.buildMutation('refund_job',{id:1n},deployment.readSource),/DEPLOYMENT_RESET_OR_MISMATCH/);
    const mismatchedReady=await app.inject({method:'GET',url:'/readyz'});
    assert.equal(mismatchedReady.statusCode,503);
    record.mismatchedDeployment={readiness:mismatchedReady.statusCode,writeRejectedBeforeSubmit:true};
  }finally{chain.getConfig=originalConfig;}

  // Model archived/missing config with a failed authoritative RPC simulation.
  chain.server.simulateTransaction=async()=>({error:'STORAGE_RESTORE_REQUIRED'}) as any;
  await assert.rejects(chain.verifyDeployment(),/CHAIN_READ_FAILED/);
  await assert.rejects(chain.buildMutation('refund_job',{id:1n},deployment.readSource),/CHAIN_READ_FAILED/);
  const archiveReady=await app.inject({method:'GET',url:'/readyz'});
  assert.equal(archiveReady.statusCode,503);
  record.archivedConfig={readiness:archiveReady.statusCode,writeRejectedBeforeSubmit:true};
  chain.server.simulateTransaction=originalSimulation;
  chain.server.simulateTransaction=async()=>({transactionData:{},restorePreamble:{transactionData:{}}}) as any;
  await assert.rejects(chain.getConfig(),/STORAGE_RESTORE_REQUIRED/);
  await assert.rejects(chain.buildMutation('refund_job',{id:1n},deployment.readSource),/STORAGE_RESTORE_REQUIRED/);
  record.restorePreamble={typedError:'STORAGE_RESTORE_REQUIRED',writeRejectedBeforeSubmit:true};
  chain.server.simulateTransaction=originalSimulation;
  assert.equal(sends,0,'no reset/archive scenario may broadcast');

  // Retention loss is a separate condition: rebuild current state but retain old event/proof evidence.
  let injected=false;
  chain.server.getEvents=async(...args:any[])=>{
    if(!injected){injected=true;throw new Error('requested cursor older than RPC retention range');}
    return originalEvents.apply(chain.server,args as any);
  };
  const rebuilt=await indexOnce(sql);
  assert(injected&&rebuilt.coverageGap,'retention fallback must mark coverage gap');
  chain.server.getEvents=originalEvents;
  const afterEvents=await sql`SELECT id,tx_hash,ledger,data FROM chain_events WHERE deployment_id=${deployment.deploymentId} ORDER BY id`;
  const afterProofs=await sql`SELECT job_id,digest,bundle,tx_hash FROM proof_bundles WHERE deployment_id=${deployment.deploymentId} ORDER BY job_id`;
  assert.equal(digest(afterEvents.filter(x=>beforeEventIds.has(x.id))),eventDigest,'previous events preserved');
  assert.equal(digest(afterProofs.filter(x=>beforeProofIds.has(x.job_id))),proofDigest,'previous proof bundles preserved');
  const gapReady=await app.inject({method:'GET',url:'/readyz'});
  assert.equal(gapReady.statusCode,503);
  assert.equal(gapReady.json().coverageGap,true);
  const [cursor]=await sql`SELECT coverage_gap,ledger FROM indexer_cursors WHERE deployment_id=${deployment.deploymentId}`;
  assert.equal(cursor.coverage_gap,true);
  record.retentionGap={readiness:gapReady.statusCode,coverageGap:true,rebuiltObjects:rebuilt.objects,previousEvents:beforeEvents.length,previousProofBundles:beforeProofs.length,eventsPreserved:true,proofBundlesPreserved:true,latestIndexedLedger:cursor.ledger};
  record.broadcasts=sends;
  record.passed=true;
  json('docs/evidence/reset-archive.json',record);
  console.log(JSON.stringify(record,null,2));
}finally{
  chain.server.getNetwork=originalNetwork;
  chain.server.simulateTransaction=originalSimulation;
  chain.server.getEvents=originalEvents;
  chain.server.sendTransaction=originalSend;
  chain.server.getAccount=originalAccount;
  if(saved)await sql`UPDATE indexer_cursors SET cursor=${saved.cursor},ledger=${saved.ledger},heartbeat=${saved.heartbeat},coverage_gap=${saved.coverage_gap} WHERE deployment_id=${deployment.deploymentId}`;
  await app.close();
}
