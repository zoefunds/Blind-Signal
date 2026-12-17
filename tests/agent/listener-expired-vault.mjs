import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import postgres from 'postgres';
import {identity} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

// Isolated local API/database fixture against real expired Testnet vault #10.
// The runner must deny policy before it can prepare a financial transaction.
const url=process.env.DATABASE_URL;if(!url)throw new Error('LOCAL_DATABASE_URL_REQUIRED');
const sql=postgres(url,{max:1,prepare:false});
const runId=randomUUID(),owner=identity('buyer').publicKey();
try{
 await sql`INSERT INTO agent_runs(id,deployment_id,owner,vault_id,state,objective,trace) VALUES(${runId},${manifest.deploymentId},${owner},'10','QUEUED',${sql.json({type:'inventory'})},'[]'::jsonb)`;
 const child=spawn(process.execPath,['--import=tsx','apps/agent/src/listener.ts','--vault','10','--once'],{cwd:process.cwd(),env:{...process.env,BLINDSIGNAL_API_ORIGIN:'http://127.0.0.1:3042'},stdio:['ignore','pipe','pipe']});
 let stdout='',stderr='';child.stdout.on('data',chunk=>stdout+=String(chunk));child.stderr.on('data',chunk=>stderr+=String(chunk));
 const exit=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{child.kill('SIGTERM');reject(new Error('LISTENER_TIMEOUT'));},60000);child.once('error',reject);child.once('exit',code=>{clearTimeout(timer);resolve(code);});});
 assert.equal(exit,0,stderr.slice(-700));
 const [row]=await sql`SELECT state,trace,objective FROM agent_runs WHERE id=${runId}`;
 assert.equal(row.state,'FAILED');assert.deepEqual(row.trace,[]);assert.equal(row.objective.errorCode,'AGENT_POLICY_DENIED');
 assert(stdout.includes('"status":"LISTENING"'));
 assert(stdout.includes('"state":"FAILED"'));
 console.log(JSON.stringify({mode:'isolated local API/database with real expired Testnet vault',runId,listenerExit:exit,state:row.state,errorCode:row.objective.errorCode,traceLength:row.trace.length,submittedHash:false,passed:true}));
}finally{await sql`DELETE FROM agent_runs WHERE id=${runId} AND deployment_id=${manifest.deploymentId}`;await sql.end();}
