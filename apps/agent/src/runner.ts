import {existsSync,mkdirSync,readFileSync,writeFileSync,renameSync,rmdirSync,openSync,writeSync,fsyncSync,closeSync} from 'node:fs';
import {identity,json} from '../../../scripts/testnet-lib.mjs';
import {deployment} from '../../../scripts/protocol-lib.js';
import {BlindSignalClient} from '../../../packages/sdk/src/index.ts';
import {assertAgentSigningIntent,type AgentSigningIntent} from '../../../packages/sdk/src/constrained-agent-signer.ts';

const argv=process.argv.slice(2);
const option=(name:string)=>argv[argv.indexOf(name)+1];
if(!argv.includes('--vault')||!/^\d+$/.test(option('--vault')))throw new Error('Usage: pnpm agent:run --vault <id> --objective inventory|revenue [--run-id unique_id]');
const id=BigInt(option('--vault'));
const objective=argv.includes('--objective')?option('--objective'):'inventory';
if(!['inventory','revenue'].includes(objective))throw new Error('OBJECTIVE_NOT_ALLOWED');
const run=argv.includes('--run-id')?option('--run-id'):`${id}-${objective}`;
if(!/^[a-zA-Z0-9_-]{1,64}$/.test(run))throw new Error('RUN_ID_INVALID');

// The stable run ID is an idempotency boundary. A new purchase needs a new ID.
const stateDir='private/agent-runs';mkdirSync(stateDir,{recursive:true,mode:0o700});
const statePath=`${stateDir}/${run}.json`,lockPath=`${stateDir}/${run}.lock`;
mkdirSync(lockPath,{mode:0o700});
try{
 type RunState={deploymentId:string;vaultId:string;objective:string;status:string;hash?:string;jobId?:string};
 let state:RunState=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')):{deploymentId:deployment.deploymentId,vaultId:String(id),objective,status:'PLANNING'};
 if(state.deploymentId!==deployment.deploymentId||state.vaultId!==String(id)||state.objective!==objective)throw new Error('RUN_ID_BOUND_TO_OTHER_INTENT');
 function save(){const temporary=`${statePath}.tmp`,fd=openSync(temporary,'w',0o600);try{writeSync(fd,JSON.stringify(state));fsyncSync(fd);}finally{closeSync(fd);}renameSync(temporary,statePath);}
 const evidencePath=`docs/evidence/agent-run-${run}.json`;
 const trace:Array<Record<string,unknown>>=existsSync(evidencePath)?JSON.parse(readFileSync(evidencePath,'utf8')).trace:[];
 function record(stage:string,fields:Record<string,unknown>={}){trace.push({stage,...fields});json(evidencePath,{run,deploymentId:deployment.deploymentId,vaultId:String(id),objective,planner:'DETERMINISTIC',trace});console.log(JSON.stringify({stage,...fields}));}
 const key=identity('agent');
 let approved:AgentSigningIntent|undefined;
 const client=new BlindSignalClient(deployment,{publicKey:key.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async xdr=>{
  if(!approved)throw new Error('AGENT_SIGNER_INTENT_MISSING');
  const tx=assertAgentSigningIntent(xdr,approved);
  tx.sign(key);return tx.toXDR();
 }});
 await client.verifyDeployment();
 let jobId:bigint|undefined=state.jobId?BigInt(state.jobId):undefined;
 if(state.hash){
  const tx=await client.server.getTransaction(state.hash);
  if(tx.status==='FAILED'){state.status='FAILED';save();record('TRANSACTION_FAILED',{hash:state.hash});process.exitCode=2;}
  else if(tx.status!=='SUCCESS'){record('PENDING_RECONCILE_REQUIRED',{hash:state.hash});process.exitCode=2;}
  else {
   const confirmed=client.abi.spec.funcResToNative('create_agent_job',tx.returnValue!) as bigint;
   if(jobId!==undefined&&jobId!==confirmed)throw new Error('RUN_JOB_ID_MISMATCH');
   jobId=confirmed;state.jobId=String(confirmed);state.status='FUNDED';save();
   if(!trace.some(event=>event.stage==='FUNDED'))record('FUNDED',{jobId:String(confirmed),hash:state.hash});
  }
 }
 if(!state.hash){
  const vault=await client.getVault(id),ledger=await client.ledger();
  if(vault.agent!==key.publicKey()||vault.revoked||vault.expires_at<=ledger.timestamp)throw new Error('AGENT_POLICY_DENIED');
  record('POLICY_VALIDATED');
  let selected:{serviceId:bigint;threshold:bigint}|undefined;
  for(const sid of vault.allowed){const s=await client.getService(sid);if(s.active&&s.terms.template_id===(objective==='inventory'?1:2)&&s.terms.price<=vault.per_job_max&&s.terms.price<=vault.available&&vault.gross_reserved_ever+s.terms.price<=vault.gross_cap){selected={serviceId:sid,threshold:s.terms.thresholds.find(t=>t===(objective==='inventory'?500n:1000000n))??s.terms.thresholds[0]};break;}}
  if(!selected)throw new Error('NO_POLICY_COMPLIANT_SERVICE');
  record('SERVICE_SELECTED',{serviceId:String(selected.serviceId),threshold:String(selected.threshold)});
  const quote=await client.quote(selected.serviceId,selected.threshold);
  const {expiresAt,fee,payout,asOfLedger,...terms}=quote;
  approved={kind:'purchase',agent:key.publicKey(),protocolId:deployment.protocolId,networkPassphrase:deployment.networkPassphrase,abi:client.abi,vaultId:id,allowedServiceIds:vault.allowed,threshold:selected.threshold,maxPriceAtomic:vault.per_job_max,expectedQuote:terms};
  save();
  let result;
  try{result=await client.mutate<bigint>('create_agent_job',{id,quote:terms},hash=>{state.hash=hash;state.status='SUBMITTED';save();record('SUBMITTED',{hash});});}
  catch(error){if(state.hash){record('PENDING_RECONCILE_REQUIRED',{hash:state.hash});process.exitCode=2;}else throw error;}
  if(result){if(result.status!=='SUCCESS'){record('PENDING_RECONCILE_REQUIRED',{hash:result.hash});process.exitCode=2;}
   else {jobId=result.result;state.jobId=String(jobId);state.status='FUNDED';save();record('FUNDED',{jobId:String(jobId),hash:result.hash});}}
 }
 if(jobId!==undefined){
  const prior=await client.getJob(jobId);
  if(prior.status===2||prior.status===3){state.status=prior.status===2?'ANSWER_CONFIRMED':'REFUNDED';save();if(!trace.some(event=>event.stage===state.status))record(state.status,{answer:prior.answer,jobId:String(jobId)});}
  else {try{const current=await client.waitForJob(jobId,{timeoutMs:Math.min(Math.max(Number(prior.terms.expires_at-(await client.ledger()).timestamp)*1000+30000,30000),900000)});state.status=current.status===2?'ANSWER_CONFIRMED':'REFUNDED';save();record(state.status,{answer:current.answer,jobId:String(jobId)});}catch(error){record(error instanceof Error&&error.message==='JOB_WAIT_TIMEOUT'?'WAIT_TIMEOUT':'WAIT_UNRESOLVED',{jobId:String(jobId),next:'Inspect the original job and hash; refund after chain expiry. Never repeat unresolved purchase.'});process.exitCode=2;}}
  if(state.status==='ANSWER_CONFIRMED'&&!trace.some(event=>event.stage==='RECOMMENDATION')){const terminal=await client.getJob(jobId);record('RECOMMENDATION',{text:terminal.answer?'Threshold met in the committed synthetic snapshot. No external order placed.':'Threshold not met in the committed synthetic snapshot. No external order placed.'});}
 }
}finally{rmdirSync(lockPath);}
