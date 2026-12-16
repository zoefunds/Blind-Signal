import assert from 'node:assert/strict';
import postgres from 'postgres';
import {createApp} from '../apps/api/src/app.js';
import {deployment,digest} from '../apps/api/src/runtime.js';

const url=process.env.DATABASE_URL;
if(!url||new URL(url).pathname!=='/blindsignal_acceptance_b03')throw new Error('ISOLATED_ACCEPTANCE_DATABASE_REQUIRED');
const sql=postgres(url,{max:12,prepare:false});
const app=createApp(sql);
const generalKey=digest('127.0.0.1:general'),authKey=digest('127.0.0.1:auth');
const jobId='acceptance-provider-concurrency',reserved=[];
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
  console.log(JSON.stringify({database:'isolated local PostgreSQL acceptance database',generalRequests:181,generalAllowed:180,generalRejected:1,authRequests:16,authValidationResponses:15,authRateRejected:1,concurrentProviderReservations:12,reservationsAccepted:1,recordsStored:1,passed:true},null,2));
}finally{
  await sql`DELETE FROM provider_submissions WHERE deployment_id=${deployment.deploymentId} AND job_id=${jobId}`;
  await sql`DELETE FROM rate_buckets WHERE key IN (${generalKey},${authKey})`;
  await app.close();
}
