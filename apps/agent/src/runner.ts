import {existsSync,mkdirSync,readFileSync,writeFileSync,renameSync,rmdirSync,openSync,writeSync,fsyncSync,closeSync} from 'node:fs';
import {identity,json} from '../../../scripts/testnet-lib.mjs';
import {deployment} from '../../../scripts/protocol-lib.js';
import {BlindSignalClient} from '../../../packages/sdk/src/index.ts';
import {assertAgentSigningIntent,type AgentSigningIntent} from '../../../packages/sdk/src/constrained-agent-signer.ts';
import {AgentObjective,canonicalJson} from '../../../packages/schemas/src/index.ts';
import {selectAgentQuote} from '../../../packages/agent/src/planner.ts';

const argv=process.argv.slice(2);
const option=(name:string)=>argv[argv.indexOf(name)+1];
if(!argv.includes('--vault')||!/^\d+$/.test(option('--vault')))throw new Error('Usage: pnpm agent:run --vault <id> --objective inventory|revenue --scope-tag <hex> --threshold <n> --max-price-atomic <n> --service-ids <ids> --run-id <unique_id>');
const id=BigInt(option('--vault'));
const rawObjective=argv.includes('--objective-b64')?option('--objective-b64'):undefined;
if(rawObjective&&(!/^[A-Za-z0-9_-]{1,2048}$/.test(rawObjective)))throw new Error('AGENT_OBJECTIVE_INVALID');
const cliObjective=!rawObjective&&argv.includes('--scope-tag')?{
 type:option('--objective'),vaultId:String(id),templateId:option('--objective')==='inventory'?1:2,
 scopeTag:option('--scope-tag'),threshold:option('--threshold'),maxPriceAtomic:option('--max-price-atomic'),
 maxSteps:argv.includes('--max-steps')?Number(option('--max-steps')):6,
 maxTimeSeconds:argv.includes('--max-time-seconds')?Number(option('--max-time-seconds')):300,
 allowedServiceIds:option('--service-ids')?.split(','),
}:null;
const typedObjective=rawObjective?AgentObjective.parse(JSON.parse(Buffer.from(rawObjective,'base64url').toString('utf8'))):cliObjective?AgentObjective.parse(cliObjective):null;
if(typedObjective&&typedObjective.vaultId!==String(id))throw new Error('AGENT_OBJECTIVE_INVALID');
const objective=typedObjective?.type??(argv.includes('--objective')?option('--objective'):'inventory');
if(!['inventory','revenue'].includes(objective))throw new Error('OBJECTIVE_NOT_ALLOWED');
if(typedObjective&&!argv.includes('--run-id'))throw new Error('RUN_ID_REQUIRED');
const run=argv.includes('--run-id')?option('--run-id'):`${id}-${objective}`;
if(!/^[a-zA-Z0-9_-]{1,64}$/.test(run))throw new Error('RUN_ID_INVALID');
const binding=typedObjective?canonicalJson(typedObjective):objective;

// The stable run ID is an idempotency boundary. A new purchase needs a new ID.
const stateDir='private/agent-runs';mkdirSync(stateDir,{recursive:true,mode:0o700});
const statePath=`${stateDir}/${run}.json`,lockPath=`${stateDir}/${run}.lock`;
mkdirSync(lockPath,{mode:0o700});
try{
 type RunState={deploymentId:string;vaultId:string;objective:string;status:string;startedAtMs?:number;hash?:string;jobId?:string};
 const existing=existsSync(statePath);
 if(!typedObjective&&!existing)throw new Error('AGENT_OBJECTIVE_FIELDS_REQUIRED');
 let state:RunState=existing?JSON.parse(readFileSync(statePath,'utf8')):{deploymentId:deployment.deploymentId,vaultId:String(id),objective:binding,status:'PLANNING',startedAtMs:Date.now()};
 if(state.deploymentId!==deployment.deploymentId||state.vaultId!==String(id)||state.objective!==binding)throw new Error('RUN_ID_BOUND_TO_OTHER_INTENT');
 function save(){const temporary=`${statePath}.tmp`,fd=openSync(temporary,'w',0o600);try{writeSync(fd,JSON.stringify(state));fsyncSync(fd);}finally{closeSync(fd);}renameSync(temporary,statePath);}
 const evidencePath=`docs/evidence/agent-run-${run}.json`;
 const trace:Array<Record<string,unknown>>=existsSync(evidencePath)?JSON.parse(readFileSync(evidencePath,'utf8')).trace:[];
 function record(stage:string,fields:Record<string,unknown>={}){trace.push({stage,...fields});json(evidencePath,{run,deploymentId:deployment.deploymentId,vaultId:String(id),objective:typedObjective??objective,planner:'DETERMINISTIC',trace});console.log(JSON.stringify({stage,...fields}));}
 const key=identity('agent');
 let approved:AgentSigningIntent|undefined;
 const client=new BlindSignalClient(deployment,{publicKey:key.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async xdr=>{
  if(!approved)throw new Error('AGENT_SIGNER_INTENT_MISSING');
  if(typedObjective&&Date.now()+5_000>=(state.startedAtMs??Date.now())+typedObjective.maxTimeSeconds*1000)throw new Error('AGENT_TIME_LIMIT');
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
  if(!typedObjective)throw new Error('AGENT_OBJECTIVE_FIELDS_REQUIRED');
  const vault=await client.getVault(id),ledger=await client.ledger();
  if(vault.agent!==key.publicKey()||vault.revoked||vault.expires_at<=ledger.timestamp)throw new Error('AGENT_POLICY_DENIED');
  record('POLICY_VALIDATED');
  const selected=await selectAgentQuote(client,vault,typedObjective,state.startedAtMs??Date.now());
  record('SERVICE_SELECTED',{serviceId:String(selected.serviceId),threshold:typedObjective.threshold});
  const quote=selected.quote;
  const {expiresAt,fee,payout,asOfLedger,...terms}=quote;
  approved={kind:'purchase',agent:key.publicKey(),protocolId:deployment.protocolId,networkPassphrase:deployment.networkPassphrase,abi:client.abi,vaultId:id,allowedServiceIds:typedObjective.allowedServiceIds.map(BigInt),threshold:BigInt(typedObjective.threshold),maxPriceAtomic:BigInt(typedObjective.maxPriceAtomic),expectedQuote:terms};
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
  else {try{const remaining=typedObjective?Math.max(1,(state.startedAtMs??Date.now())+typedObjective.maxTimeSeconds*1000-Date.now()):900000;const current=await client.waitForJob(jobId,{timeoutMs:Math.min(Math.max(Number(prior.terms.expires_at-(await client.ledger()).timestamp)*1000+30000,30000),remaining,900000)});state.status=current.status===2?'ANSWER_CONFIRMED':'REFUNDED';save();record(state.status,{answer:current.answer,jobId:String(jobId)});}catch(error){record(error instanceof Error&&error.message==='JOB_WAIT_TIMEOUT'?'WAIT_TIMEOUT':'WAIT_UNRESOLVED',{jobId:String(jobId),next:'Inspect the original job and hash; refund after chain expiry. Never repeat unresolved purchase.'});process.exitCode=2;}}
  if(state.status==='ANSWER_CONFIRMED'&&!trace.some(event=>event.stage==='RECOMMENDATION')){const terminal=await client.getJob(jobId);record('RECOMMENDATION',{text:terminal.answer?'Threshold met in the committed synthetic snapshot. No external order placed.':'Threshold not met in the committed synthetic snapshot. No external order placed.'});}
 }
}finally{rmdirSync(lockPath);}
