import assert from 'node:assert/strict';
import postgres from 'postgres';
import {createApp} from '../apps/api/src/app.js';
import {chain,deployment} from '../apps/api/src/runtime.js';

const url=process.env.DATABASE_URL;
if(!url||new URL(url).pathname!=='/blindsignal_acceptance_b03')throw new Error('ISOLATED_ACCEPTANCE_DATABASE_REQUIRED');
const sql=postgres(url,{max:3,prepare:false});
const app=createApp(sql);
const [baseline]=await sql`SELECT ledger,heartbeat,coverage_gap FROM indexer_cursors WHERE deployment_id=${deployment.deploymentId}`;
if(!baseline||baseline.coverage_gap)throw new Error('VALID_INDEX_CURSOR_REQUIRED');
const [counts]=await sql`SELECT (SELECT count(*) FROM chain_events) AS events,(SELECT count(*) FROM chain_objects) AS objects,(SELECT count(*) FROM proof_bundles) AS proofs`;
const originalGetNetwork=chain.server.getNetwork;
try{
  const healthy=await app.inject({method:'GET',url:'/readyz'});
  assert.equal(healthy.statusCode,200);
  await sql`UPDATE indexer_cursors SET heartbeat=now()-interval '11 minutes' WHERE deployment_id=${deployment.deploymentId}`;
  const staleRead=await app.inject({method:'GET',url:'/v1/services'});
  assert.equal(staleRead.statusCode,200);
  assert.equal(staleRead.json().stale,true);
  const staleReady=await app.inject({method:'GET',url:'/readyz'});
  assert.equal(staleReady.statusCode,503);
  assert.equal(staleReady.json().indexStale,true);
  await sql`UPDATE indexer_cursors SET heartbeat=now(),coverage_gap=true WHERE deployment_id=${deployment.deploymentId}`;
  const gap=await app.inject({method:'GET',url:'/readyz'});
  assert.equal(gap.statusCode,503);
  assert.equal(gap.json().coverageGap,true);
  await sql`UPDATE indexer_cursors SET coverage_gap=false WHERE deployment_id=${deployment.deploymentId}`;
  chain.server.getNetwork=async()=>{throw new Error('ISOLATED_RPC_OUTAGE');};
  const rpcReady=await app.inject({method:'GET',url:'/readyz'});
  assert.equal(rpcReady.statusCode,503);
  const rpcQuote=await app.inject({method:'POST',url:'/v1/quotes',payload:{serviceId:'1',threshold:'500'},headers:{origin:'http://localhost:3000'}});
  assert.equal(rpcQuote.statusCode,503);
  chain.server.getNetwork=originalGetNetwork;
  const [after]=await sql`SELECT (SELECT count(*) FROM chain_events) AS events,(SELECT count(*) FROM chain_objects) AS objects,(SELECT count(*) FROM proof_bundles) AS proofs`;
  assert.deepEqual(after,counts);
  console.log(JSON.stringify({network:'Stellar Testnet',database:'isolated local PostgreSQL acceptance database',healthyStatus:healthy.statusCode,staleRead:staleRead.json().stale,staleReadyStatus:staleReady.statusCode,coverageGapStatus:gap.statusCode,rpcReadyStatus:rpcReady.statusCode,rpcQuoteStatus:rpcQuote.statusCode,indexedCountsUnchanged:after,passed:true},null,2));
}finally{
  chain.server.getNetwork=originalGetNetwork;
  await sql`UPDATE indexer_cursors SET ledger=${baseline.ledger},heartbeat=${baseline.heartbeat},coverage_gap=${baseline.coverage_gap} WHERE deployment_id=${deployment.deploymentId}`;
  await app.close();
}
