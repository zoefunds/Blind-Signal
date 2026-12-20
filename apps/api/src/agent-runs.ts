import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z} from 'zod';
import {Id,AgentObjective,canonicalJson} from '../../../packages/schemas/src/index.js';
import {selectAgentQuote} from '../../../packages/agent/src/planner.js';
import {assertAgentRunCompletion} from '../../../packages/agent/src/report-integrity.js';
import {session} from './auth.js';
import {chain,deployment,type Database} from './runtime.js';

const RunId=z.string().uuid();
const TraceEvent=z.object({
  stage:z.enum(['POLICY_VALIDATED','SERVICE_SELECTED','SUBMITTED','FUNDED','TRANSACTION_FAILED','PENDING_RECONCILE_REQUIRED','ANSWER_CONFIRMED','REFUNDED','WAIT_TIMEOUT','WAIT_UNRESOLVED','RECOMMENDATION']),
  serviceId:Id.optional(),threshold:Id.optional(),hash:z.string().regex(/^[a-f0-9]{64}$/).optional(),
  jobId:Id.optional(),answer:z.boolean().nullable().optional(),
}).strict();
const Report=z.object({state:z.enum(['RUNNING','COMPLETED','FAILED','STOPPED','NEEDS_RECONCILIATION']),trace:z.array(TraceEvent).max(40),errorCode:z.enum(['AGENT_POLICY_DENIED','AGENT_OBJECTIVE_INVALID','AGENT_TIME_LIMIT','NO_POLICY_COMPLIANT_SERVICE','PENDING_RECONCILE_REQUIRED','RUNNER_EXITED','RUN_STOPPED']).optional()}).strict();
const runParams=(req:FastifyRequest)=>z.object({id:RunId}).parse(req.params).id;
const vaultParams=(req:FastifyRequest)=>z.object({id:Id}).parse(req.params).id;
const notFound=()=>Object.assign(new Error('AGENT_RUN_NOT_FOUND'),{statusCode:404});
const forbidden=()=>Object.assign(new Error('FORBIDDEN'),{statusCode:403});
const conflict=(code:string)=>Object.assign(new Error(code),{statusCode:409});

export function agentRunRoutes(app:FastifyInstance,sql:Database){
  async function ownerVault(req:FastifyRequest,id:string,mutation=false){
    const s=await session(sql,req,mutation);
    const vault=await chain.getVault(BigInt(id));
    if(vault.owner!==s.address)throw forbidden();
    return vault;
  }
  async function agentRun(req:FastifyRequest,id:string,mutation=false){
    const s=await session(sql,req,mutation);
    const [run]=await sql`SELECT * FROM agent_runs WHERE id=${id} AND deployment_id=${deployment.deploymentId}`;
    if(!run)throw notFound();
    const vault=await chain.getVault(BigInt(run.vault_id));
    if(vault.agent!==s.address)throw forbidden();
    return run;
  }
  app.get('/v1/vaults/:id/agent-runs',async(req)=>{
    const id=vaultParams(req);await ownerVault(req,id);
    const q=z.object({limit:z.coerce.number().int().min(1).max(100).default(20),cursor:z.coerce.number().int().min(0).max(100000).default(0)}).strict().parse(req.query);
    const rows=await sql`SELECT id,vault_id,state,objective,trace,stop_requested,created_at,updated_at FROM agent_runs WHERE deployment_id=${deployment.deploymentId} AND vault_id=${id} ORDER BY created_at DESC,id DESC LIMIT ${q.limit+1} OFFSET ${q.cursor}`;
    return {data:rows.slice(0,q.limit),nextCursor:rows.length>q.limit?q.cursor+q.limit:null,source:'AGENT_REPORTED_AND_OWNER_REQUESTED'};
  });
  app.post('/v1/vaults/:id/agent-runs',async(req)=>{
    const id=vaultParams(req),vault=await ownerVault(req,id,true);
    const {objective}=z.object({objective:AgentObjective}).strict().parse(req.body);
    const ledger=await chain.ledger();
    if(vault.revoked||vault.expires_at<=ledger.timestamp)throw conflict('VAULT_POLICY_INACTIVE');
    if(vault.gross_reserved_ever>=vault.gross_cap)throw conflict('VAULT_GROSS_CAP_EXHAUSTED');
    if(objective.vaultId!==id||objective.templateId!==(objective.type==='inventory'?1:2)||
       objective.allowedServiceIds.some(serviceId=>!vault.allowed.includes(BigInt(serviceId)))||
       BigInt(objective.maxPriceAtomic)>vault.per_job_max||
       BigInt(objective.maxPriceAtomic)>vault.available||
       vault.gross_reserved_ever+BigInt(objective.maxPriceAtomic)>vault.gross_cap)throw conflict('AGENT_OBJECTIVE_OUTSIDE_VAULT');
    try{await selectAgentQuote(chain,vault,objective);}catch(error){
      if(error instanceof Error&&['AGENT_POLICY_DENIED','NO_POLICY_COMPLIANT_SERVICE','AGENT_TIME_LIMIT'].includes(error.message))throw conflict(error.message);
      throw error;
    }
    const runId=randomUUID();
    try{
      await sql`INSERT INTO agent_runs(id,deployment_id,owner,vault_id,state,objective,trace) VALUES(${runId},${deployment.deploymentId},${vault.owner},${id},'QUEUED',${sql.json(objective)},'[]'::jsonb)`;
    }catch(error){if((error as {code?:string}).code==='23505')throw conflict('AGENT_RUN_ALREADY_ACTIVE');throw error;}
    return {id:runId,vaultId:id,objective,state:'QUEUED',source:'OWNER_REQUESTED',runnerCommand:`pnpm agent:listen --vault ${id}`};
  });
  app.post('/v1/agent-runs/:id/stop',async(req)=>{
    const id=runParams(req),s=await session(sql,req,true);
    const [run]=await sql`SELECT owner FROM agent_runs WHERE id=${id} AND deployment_id=${deployment.deploymentId}`;
    if(!run)throw notFound();
    if(run.owner!==s.address)throw forbidden();
    const [updated]=await sql`UPDATE agent_runs SET stop_requested=true,state=CASE WHEN state='QUEUED' THEN 'STOPPED' ELSE state END,updated_at=now() WHERE id=${id} AND deployment_id=${deployment.deploymentId} RETURNING state,stop_requested`;
    return {id,state:updated.state,stopRequested:updated.stop_requested};
  });
  app.post('/v1/agent-runs/:id/resume',async(req)=>{
    const id=runParams(req),s=await session(sql,req,true);
    const [run]=await sql`SELECT owner,state,updated_at FROM agent_runs WHERE id=${id} AND deployment_id=${deployment.deploymentId}`;
    if(!run)throw notFound();
    if(run.owner!==s.address)throw forbidden();
    if(run.state!=='NEEDS_RECONCILIATION'&&!(run.state==='RUNNING'&&Date.now()-new Date(run.updated_at).getTime()>30*60_000))throw conflict('RUN_NOT_RECOVERABLE');
    const [updated]=await sql`UPDATE agent_runs SET state='QUEUED',stop_requested=false,updated_at=now() WHERE id=${id} AND deployment_id=${deployment.deploymentId} AND state=${run.state} RETURNING id,state`;
    if(!updated)throw conflict('AGENT_RUN_CHANGED');
    return {id,state:updated.state,source:'OWNER_REQUESTED_SAME_RUN_ID'};
  });
  app.post('/v1/agent-runs/claim',async(req)=>{
    const s=await session(sql,req,true);
    const {vaultId}=z.object({vaultId:Id}).strict().parse(req.body);
    const vault=await chain.getVault(BigInt(vaultId));
    if(vault.agent!==s.address)throw forbidden();
    const [run]=await sql`UPDATE agent_runs SET state='RUNNING',updated_at=now() WHERE id=(SELECT id FROM agent_runs WHERE deployment_id=${deployment.deploymentId} AND vault_id=${vaultId} AND state='QUEUED' AND stop_requested=false ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id,vault_id,objective,state,trace,stop_requested`;
    return {run:run??null,source:'OWNER_REQUESTED'};
  });
  app.get('/v1/agent-runs/:id/control',async(req)=>{
    const id=runParams(req),run=await agentRun(req,id);
    return {id,stopRequested:run.stop_requested,state:run.state};
  });
  app.post('/v1/agent-runs/:id/report',async(req)=>{
    const id=runParams(req),prior=await agentRun(req,id,true),report=Report.parse(req.body);
    if(prior.state!=='RUNNING')throw conflict('AGENT_RUN_NOT_ACTIVE');
    const previous=prior.trace as unknown[];
    if(report.trace.length<previous.length||canonicalJson(report.trace.slice(0,previous.length))!==canonicalJson(previous))throw conflict('AGENT_TRACE_NOT_APPEND_ONLY');
    const submitted=report.trace.some(event=>event.stage==='SUBMITTED');
    if(report.state==='NEEDS_RECONCILIATION'&&!submitted)throw conflict('RECONCILIATION_HASH_REQUIRED');
    if((report.state==='STOPPED'||report.state==='FAILED')&&submitted&&!report.trace.some(event=>event.stage==='TRANSACTION_FAILED'))throw conflict('SUBMITTED_HASH_REQUIRES_RECONCILIATION');
    const {errorCode:_priorErrorCode,...ownedObjective}=prior.objective as Record<string,unknown>;
    if(report.state==='COMPLETED'){
      const terminal=[...report.trace].reverse().find(event=>event.stage==='ANSWER_CONFIRMED'||event.stage==='REFUNDED');
      if(!terminal?.jobId)throw conflict('CONFIRMED_JOB_REQUIRED');
      const job=await chain.getJob(BigInt(terminal.jobId));
      const hash=report.trace.find(event=>event.stage==='SUBMITTED')?.hash;
      if(!hash)throw conflict('AGENT_TERMINAL_TRACE_MISMATCH');
      const transaction=await chain.server.getTransaction(hash);
      if(transaction.status!=='SUCCESS'||!transaction.returnValue)throw conflict('AGENT_TERMINAL_TRANSACTION_MISMATCH');
      try{
        const transactionJobId=chain.abi.spec.funcResToNative('create_agent_job',transaction.returnValue) as bigint;
        assertAgentRunCompletion({objective:ownedObjective,runCreatedAt:new Date(prior.created_at),vaultId:prior.vault_id,agent:(await chain.getVault(BigInt(prior.vault_id))).agent,job,trace:report.trace,transactionXdr:transaction.envelopeXdr.toXDR('base64'),transactionJobId,protocolId:deployment.protocolId,networkPassphrase:deployment.networkPassphrase});
      }catch(error){throw conflict(error instanceof Error&&error.message.startsWith('AGENT_')?error.message:'AGENT_TERMINAL_TRANSACTION_MISMATCH');}
    }
    const [updated]=await sql`UPDATE agent_runs SET state=${report.state},trace=${sql.json(report.trace)},objective=${sql.json(report.errorCode?{...ownedObjective,errorCode:report.errorCode}:ownedObjective)},updated_at=now() WHERE id=${id} AND deployment_id=${deployment.deploymentId} AND state=${prior.state} AND trace=${sql.json(previous)} RETURNING id,state,trace,stop_requested`;
    if(!updated)throw conflict('AGENT_RUN_CHANGED');
    return {id,state:updated.state,traceLength:updated.trace.length,stopRequested:updated.stop_requested,source:'AGENT_REPORTED'};
  });
}
