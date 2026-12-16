import assert from 'node:assert/strict';
import postgres from 'postgres';
import {createApp} from '../apps/api/src/app.js';
import {deployment,digest} from '../apps/api/src/runtime.js';
import {json} from './testnet-lib.mjs';

const url=process.env.DATABASE_URL;
if(!url||new URL(url).pathname!=='/blindsignal_acceptance_b03')throw new Error('ISOLATED_ACCEPTANCE_DATABASE_REQUIRED');
const sql=postgres(url,{max:12,prepare:false});
const app=createApp(sql);
const generalKey=digest('127.0.0.1:general'),authKey=digest('127.0.0.1:auth');
const jobId='acceptance-provider-concurrency',reserved=[];
const leaseOperation='provider-prove';
try{
  await sql`DELETE FROM rate_buckets WHERE key IN (${generalKey},${authKey})`;
  for(let n=1;n<=181;n++){
    const response=await app.inject({method:'GET',url:'/healthz'});
    assert.equal(response.statusCode,n<=180?200:429,`general request ${n}`);
  }
  for(let n=1;n<=16;n++){
    const response=await app.inject({method:'POST',url:'/v1/auth/challenge',payload:{address:'invalid'},headers:{origin:'http://localhost:3000'}});
    assert.equal(response.statusCode,n<=15?400:429,`auth request ${n}`);
  }
  const contenders=Array.from({length:12},(_,n)=>sql`INSERT INTO provider_submissions(deployment_id,job_id,tx_hash,status) VALUES(${deployment.deploymentId},${jobId},${n.toString(16).padStart(64,'0')},'SUBMITTED') ON CONFLICT(deployment_id,job_id) DO UPDATE SET tx_hash=EXCLUDED.tx_hash,status='SUBMITTED',updated_at=now() WHERE provider_submissions.status='FAILED' RETURNING tx_hash`);
  for(const result of await Promise.all(contenders))if(result.length)reserved.push(result[0].tx_hash);
  assert.equal(reserved.length,1);
  const [row]=await sql`SELECT count(*) AS count FROM provider_submissions WHERE deployment_id=${deployment.deploymentId} AND job_id=${jobId}`;
  assert.equal(Number(row.count),1);
  const leaseContenders=Array.from({length:12},(_,n)=>sql`INSERT INTO worker_leases(deployment_id,operation,worker,expires_at) VALUES(${deployment.deploymentId},${leaseOperation},${`acceptance-${n}`},now()+interval '4 minutes') ON CONFLICT(deployment_id,operation) DO UPDATE SET worker=EXCLUDED.worker,expires_at=EXCLUDED.expires_at,attempts=worker_leases.attempts+1 WHERE worker_leases.expires_at<now() RETURNING worker`);
  const acquired=(await Promise.all(leaseContenders)).filter(x=>x.length).map(x=>x[0].worker);
  assert.equal(acquired.length,1,'only one proof worker may acquire capacity');
  await sql`UPDATE worker_leases SET expires_at=now()-interval '1 second' WHERE deployment_id=${deployment.deploymentId} AND operation=${leaseOperation}`;
  const takeover=await sql`INSERT INTO worker_leases(deployment_id,operation,worker,expires_at) VALUES(${deployment.deploymentId},${leaseOperation},'acceptance-takeover',now()+interval '4 minutes') ON CONFLICT(deployment_id,operation) DO UPDATE SET worker=EXCLUDED.worker,expires_at=EXCLUDED.expires_at,attempts=worker_leases.attempts+1 WHERE worker_leases.expires_at<now() RETURNING worker,attempts`;
  assert.equal(takeover.length,1);assert.equal(takeover[0].worker,'acceptance-takeover');assert.equal(takeover[0].attempts,2);
  const staleRelease=await sql`DELETE FROM worker_leases WHERE deployment_id=${deployment.deploymentId} AND operation=${leaseOperation} AND worker=${acquired[0]} RETURNING worker`;
  assert.equal(staleRelease.length,0,'old worker cannot release replacement lease');
  const result={database:'isolated local PostgreSQL acceptance database',generalRequests:181,generalAllowed:180,generalRejected:1,authRequests:16,authValidationResponses:15,authRateRejected:1,concurrentProviderReservations:12,reservationsAccepted:1,recordsStored:1,concurrentProofLeaseAttempts:12,proofLeasesAccepted:1,expiredLeaseTakeover:true,staleWorkerReleaseBlocked:true,cleanup:'test reservation, lease and rate buckets deleted',passed:true};
  json('docs/evidence/rate-and-lease.json',result);
  console.log(JSON.stringify(result,null,2));
}finally{
  await sql`DELETE FROM provider_submissions WHERE deployment_id=${deployment.deploymentId} AND job_id=${jobId}`;
  await sql`DELETE FROM worker_leases WHERE deployment_id=${deployment.deploymentId} AND operation=${leaseOperation}`;
  await sql`DELETE FROM rate_buckets WHERE key IN (${generalKey},${authKey})`;
  await app.close();
}
