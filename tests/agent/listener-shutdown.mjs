import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
import postgres from 'postgres';
import {identity} from '../../scripts/testnet-lib.mjs';
import manifest from '../../deployments/testnet.json' with {type:'json'};

// Isolated local API/database fixture. The on-chain vault is already expired,
// and SIGTERM must stop the child before any purchase can be prepared.
const url=process.env.DATABASE_URL;if(!url)throw new Error('LOCAL_DATABASE_URL_REQUIRED');
const sql=postgres(url,{max:1,prepare:false});
const runId=randomUUID(),owner=identity('buyer').publicKey();
let child;
try{
 await sql`INSERT INTO agent_runs(id,deployment_id,owner,vault_id,state,objective,trace) VALUES(${runId},${manifest.deploymentId},${owner},'10','QUEUED',${sql.json({type:'inventory'})},'[]'::jsonb)`;
 child=spawn(process.execPath,['--import=tsx','apps/agent/src/listener.ts','--vault','10','--once'],{cwd:process.cwd(),env:{...process.env,BLINDSIGNAL_API_ORIGIN:'http://127.0.0.1:3042'},stdio:['ignore','pipe','pipe']});
 let stderr='';child.stderr.on('data',chunk=>stderr+=String(chunk));
 const deadline=Date.now()+30000;
 while(Date.now()<deadline){
  const [row]=await sql`SELECT state FROM agent_runs WHERE id=${runId}`;
  if(row.state==='RUNNING')break;
  await new Promise(resolve=>setTimeout(resolve,50));
 }
 const [claimed]=await sql`SELECT state FROM agent_runs WHERE id=${runId}`;assert.equal(claimed.state,'RUNNING');
 child.kill('SIGTERM');
 const exit=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{child.kill('SIGKILL');reject(new Error('LISTENER_SHUTDOWN_TIMEOUT'));},30000);child.once('error',reject);child.once('exit',code=>{clearTimeout(timer);resolve(code);});});
 assert.equal(exit,0,stderr.slice(-700));
 const [result]=await sql`SELECT state,trace,stop_requested FROM agent_runs WHERE id=${runId}`;
 assert.equal(result.state,'STOPPED');assert.deepEqual(result.trace,[]);
 const processes=execFileSync('ps',['-axo','command'],{encoding:'utf8'});
 assert(!processes.split('\n').some(line=>line.includes('apps/agent/src/runner.ts')&&line.includes(runId)),'RUNNER_ORPHANED');
 console.log(JSON.stringify({mode:'isolated local API/database; real expired Testnet vault',runId,listenerExit:exit,state:result.state,traceLength:result.trace.length,runnerOrphaned:false,transactionSigning:false,passed:true}));
}finally{
 if(child?.exitCode===null)child.kill('SIGKILL');
 await sql`DELETE FROM agent_runs WHERE id=${runId} AND deployment_id=${manifest.deploymentId}`;
 await sql.end();
}
