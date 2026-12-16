import assert from 'node:assert/strict';
import postgres from 'postgres';
import {createApp} from '../apps/api/src/app.js';
import {Atomic,Field} from '../packages/schemas/src/index.js';

const url=process.env.DATABASE_URL;
if(!url||new URL(url).pathname!=='/blindsignal_acceptance_b03')throw new Error('ISOLATED_ACCEPTANCE_DATABASE_REQUIRED');
const sql=postgres(url,{max:3,prepare:false});
const app=createApp(sql);
for(const schema of [Atomic,Field])for(const malformed of ['1.0','1e3','-1','x'.repeat(200)])assert.equal(schema.safeParse(malformed).success,false);
const origin='http://localhost:3000';
const requests:[string,string,unknown,number][]=[
  ['GET','/v1/services?limit=101',undefined,400],
  ['GET','/v1/services?status=9',undefined,400],
  ['GET','/v1/services?sort=arbitrary',undefined,400],
  ['GET','/v1/jobs/0',undefined,400],
  ['GET','/v1/vaults/-1',undefined,400],
  ['GET','/v1/providers/invalid/presence',undefined,400],
  ['GET','/v1/metadata/invalid',undefined,400],
  ['POST','/v1/quotes',{serviceId:'0',threshold:'500'},400],
  ['POST','/v1/quotes',{serviceId:'1',threshold:'-1'},400],
  ['POST','/v1/quotes',{serviceId:'1',threshold:'500',admin:true},400],
  ['POST','/v1/transactions/observe',{hash:'invalid'},400],
  ['POST','/v1/funding/xlm',{address:'invalid'},400],
  ['POST','/v1/auth/challenge',{address:'invalid'},400],
  ['GET','/v1/me',undefined,401],
  ['PATCH','/v1/me',{display_name:'evil',bio:'',reduced_motion:false,compact_tables:false},401],
  ['POST','/v1/metadata',{},401],
  ['POST','/v1/provider/heartbeat',{},401],
  ['POST','/v1/me/notifications/read',{},401],
  ['POST','/internal/index',{},403],
  ['POST','/v1/agent-runs/1/stop',{},404],
];
for(const value of ['', '0', '-1', '+1', '1.0', '1e3', 'NaN', ' 1 ', '18446744073709551616', '9'.repeat(200), null, false, [], {}]){
  requests.push(['POST','/v1/quotes',{serviceId:value,threshold:'500'},400]);
  requests.push(['POST','/v1/quotes',{serviceId:'1',threshold:value},400]);
}
const counts=async()=>{const [row]=await sql`SELECT (SELECT count(*) FROM chain_events) AS events,(SELECT count(*) FROM chain_objects) AS objects,(SELECT count(*) FROM proof_bundles) AS proofs,(SELECT count(*) FROM transactions) AS transactions,(SELECT count(*) FROM sessions) AS sessions,(SELECT count(*) FROM agent_runs) AS agent_runs,(SELECT count(*) FROM public_metadata) AS metadata`;return row;};
try{
  const before=await counts();
  const results=[];
  for(const [method,path,payload,expected] of requests){
    const response=await app.inject({method,url:path,...(payload===undefined?{}:{payload}),headers:{origin}});
    const body=response.json();
    assert.equal(response.statusCode,expected,`${method} ${path}: ${JSON.stringify(body)}`);
    if(expected!==404)assert.equal(typeof body.error?.code,'string');
    results.push({method,path,status:response.statusCode,code:body.error?.code??'NOT_FOUND'});
  }
  const after=await counts();assert.deepEqual(after,before);
  console.log(JSON.stringify({network:'Stellar Testnet',database:'isolated local PostgreSQL acceptance database',checks:results,protectedCountsUnchanged:after,passed:true},null,2));
}finally{await app.close();}
