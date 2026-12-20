import {createHash} from 'node:crypto';
import {spawn,type ChildProcess} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import {identity} from '../../../scripts/testnet-lib.mjs';
import {deployment} from '../../../scripts/protocol-lib.js';
import {BlindSignalClient} from '../../../packages/sdk/src/index.ts';
import {AgentObjective} from '../../../packages/schemas/src/index.ts';

const argv=process.argv.slice(2),at=argv.indexOf('--vault');
if(at<0||!/^(0|[1-9][0-9]*)$/.test(argv[at+1]??''))throw new Error('Usage: pnpm agent:listen --vault <id> [--once]');
const vaultId=argv[at+1],once=argv.includes('--once');
const base=process.env.BLINDSIGNAL_API_ORIGIN??'https://blind-signal-api.vercel.app';
if(!base.startsWith('https://')&&!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw new Error('AGENT_API_ORIGIN_INVALID');
const key=identity('agent');
const chain=new BlindSignalClient(deployment);
await chain.verifyDeployment();
const vault=await chain.getVault(BigInt(vaultId));
if(vault.agent!==key.publicKey())throw new Error('LOCAL_AGENT_KEY_DOES_NOT_MATCH_VAULT');
let shutdown=false,activeChild:ChildProcess|null=null;
for(const signal of ['SIGINT','SIGTERM'] as const)process.on(signal,()=>{
  shutdown=true;
  activeChild?.kill('SIGTERM');
});
let token='';
async function login(){
  const challengeResponse=await fetch(base+'/v1/auth/challenge',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({address:key.publicKey()}),signal:AbortSignal.timeout(30000)});
  if(!challengeResponse.ok)throw new Error(`AGENT_AUTH_CHALLENGE_${challengeResponse.status}`);
  const challenge=await challengeResponse.json() as {nonce:string;message:string};
  const digest=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(challenge.message)])).digest();
  const signature=Buffer.from(key.sign(digest)).toString('base64');
  const verifyResponse=await fetch(base+'/v1/auth/verify',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({nonce:challenge.nonce,address:key.publicKey(),signature,client:'cli'}),signal:AbortSignal.timeout(30000)});
  if(!verifyResponse.ok)throw new Error(`AGENT_AUTH_VERIFY_${verifyResponse.status}`);
  const result=await verifyResponse.json() as {token:string};
  token=result.token;
}
async function request<T>(method:string,path:string,body?:object):Promise<T>{
  if(!token)await login();
  const ambiguousClaim=path==='/v1/agent-runs/claim';
  let authRetry=false;
  for(let attempt=0;attempt<4;attempt++){
    let response:Response;
    try{response=await fetch(base+path,{method,headers:{authorization:`Bearer ${token}`,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});}
    catch(error){if(ambiguousClaim)throw new Error('AGENT_CLAIM_RESPONSE_AMBIGUOUS: inspect hosted run state before retrying');if(attempt<3){await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));continue;}throw error;}
    if(response.status===401&&!authRetry){authRetry=true;await login();continue;}
    if([502,503,504].includes(response.status)&&ambiguousClaim)throw new Error('AGENT_CLAIM_RESPONSE_AMBIGUOUS: inspect hosted run state before retrying');
    if([502,503,504].includes(response.status)&&attempt<3){await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));continue;}
    if(!response.ok)throw new Error(`AGENT_API_${response.status}:${path}`);
    return await response.json() as T;
  }
  throw new Error('AGENT_AUTH_UNAVAILABLE');
}
type TraceEvent={stage:string;serviceId?:string;threshold?:string;hash?:string;jobId?:string;answer?:boolean|null};
const stages=new Set(['POLICY_VALIDATED','SERVICE_SELECTED','SUBMITTED','FUNDED','TRANSACTION_FAILED','PENDING_RECONCILE_REQUIRED','ANSWER_CONFIRMED','REFUNDED','WAIT_TIMEOUT','WAIT_UNRESOLVED','RECOMMENDATION']);
function traceFor(runId:string):TraceEvent[]|null{
  const path=`docs/evidence/agent-run-${runId}.json`;
  if(!existsSync(path))return [];
  try{
    const data=JSON.parse(readFileSync(path,'utf8')) as {run?:string;deploymentId?:string;vaultId?:string;trace?:Array<Record<string,unknown>>};
    if(data.run!==runId||data.deploymentId!==deployment.deploymentId||data.vaultId!==vaultId||!Array.isArray(data.trace))throw new Error('LOCAL_RUN_TRACE_MISMATCH');
    return data.trace.map(event=>{
      if(typeof event.stage!=='string'||!stages.has(event.stage))throw new Error('LOCAL_RUN_TRACE_STAGE_INVALID');
      const result:TraceEvent={stage:event.stage};
      for(const name of ['serviceId','threshold','hash','jobId'] as const)if(typeof event[name]==='string')result[name]=event[name] as string;
      if(typeof event.answer==='boolean'||event.answer===null)result.answer=event.answer as boolean|null;
      return result;
    });
  }catch(error){if(error instanceof SyntaxError)return null;throw error;}
}
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
async function handle(run:{id:string;vault_id:string;objective:unknown}){
  if(run.vault_id!==vaultId||!/^[a-f0-9-]{36}$/.test(run.id))throw new Error('CLAIMED_RUN_INVALID');
  const parsed=AgentObjective.safeParse(run.objective);
  if(!parsed.success||parsed.data.vaultId!==vaultId){
    await request('POST',`/v1/agent-runs/${run.id}/report`,{state:'FAILED',trace:[],errorCode:'AGENT_OBJECTIVE_INVALID'});
    console.log(JSON.stringify({runId:run.id,vaultId,state:'FAILED',errorCode:'AGENT_OBJECTIVE_INVALID'}));
    return;
  }
  const args=['--import=tsx','apps/agent/src/runner.ts','--vault',vaultId,'--objective-b64',Buffer.from(JSON.stringify(parsed.data)).toString('base64url'),'--run-id',run.id];
  const child=spawn(process.execPath,args,{cwd:process.cwd(),stdio:['ignore','inherit','pipe'],env:process.env});
  activeChild=child;
  let exited=false,exitCode:number|null=null,stopped=false,stderr='';
  child.stderr?.on('data',chunk=>{stderr=(stderr+String(chunk)).slice(-8192);});
  child.once('exit',code=>{exited=true;exitCode=code;});
  let lastTraceLength=-1,lastHeartbeat=0,currentTrace:TraceEvent[]=[];
  try{
    if(shutdown){stopped=true;child.kill('SIGTERM');}
    while(!exited){
      await sleep(3000);
      const fresh=traceFor(run.id);if(fresh)currentTrace=fresh;
      if(currentTrace.length!==lastTraceLength||Date.now()-lastHeartbeat>15000){
        await request('POST',`/v1/agent-runs/${run.id}/report`,{state:'RUNNING',trace:currentTrace});
        lastTraceLength=currentTrace.length;lastHeartbeat=Date.now();
      }
      if(shutdown&&!stopped){stopped=true;child.kill('SIGTERM');}
      if(exited)break;
      const control=await request<{stopRequested:boolean}>('GET',`/v1/agent-runs/${run.id}/control`);
      if(control.stopRequested&&!stopped){stopped=true;child.kill('SIGTERM');}
    }
  }catch(error){
    if(!exited){
      child.kill('SIGTERM');
      await new Promise<void>(resolve=>{
        const timer=setTimeout(()=>{if(!exited)child.kill('SIGKILL');resolve();},5000);
        child.once('exit',()=>{clearTimeout(timer);resolve();});
      });
    }
    // A failed status/control poll must never make a submitted hash disappear
    // from the hosted run. Preserve the original ID for reconciliation.
    try{
      const trace=traceFor(run.id)??currentTrace;
      const submitted=trace.some(event=>event.stage==='SUBMITTED');
      await request('POST',`/v1/agent-runs/${run.id}/report`,{state:submitted?'NEEDS_RECONCILIATION':'FAILED',trace,errorCode:submitted?'PENDING_RECONCILE_REQUIRED':'RUNNER_EXITED'});
    }catch(reportError){console.error(JSON.stringify({runId:run.id,stage:'REPORT_AFTER_API_FAILURE_FAILED',message:String(reportError)}));}
    throw error;
  }finally{
    activeChild=null;
  }
  const trace=traceFor(run.id)??currentTrace,submitted=trace.some(event=>event.stage==='SUBMITTED'),confirmedFailure=trace.some(event=>event.stage==='TRANSACTION_FAILED');
  const state=stopped?(submitted?'NEEDS_RECONCILIATION':'STOPPED'):exitCode===0?'COMPLETED':submitted&&!confirmedFailure?'NEEDS_RECONCILIATION':'FAILED';
  const errorCode=state==='NEEDS_RECONCILIATION'?'PENDING_RECONCILE_REQUIRED':stopped?'RUN_STOPPED':stderr.includes('AGENT_POLICY_DENIED')?'AGENT_POLICY_DENIED':stderr.includes('AGENT_TIME_LIMIT')?'AGENT_TIME_LIMIT':stderr.includes('NO_POLICY_COMPLIANT_SERVICE')?'NO_POLICY_COMPLIANT_SERVICE':exitCode===0?undefined:'RUNNER_EXITED';
  await request('POST',`/v1/agent-runs/${run.id}/report`,{state,trace,...(errorCode?{errorCode}:{})});
  console.log(JSON.stringify({runId:run.id,vaultId,state,traceLength:trace.length}));
}
console.log(JSON.stringify({status:'LISTENING',network:'testnet',vaultId,agent:key.publicKey(),api:base}));
while(!shutdown){
  const {run}=await request<{run:null|{id:string;vault_id:string;objective:unknown}}>('POST','/v1/agent-runs/claim',{vaultId});
  if(run)await handle(run);
  if(once||shutdown)break;
  await sleep(5000);
}
