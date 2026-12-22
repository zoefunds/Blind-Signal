import {registerOpenApi} from './openapi.js';
import {preferenceRoutes} from './preferences.js';
import {agentRunRoutes} from './agent-runs.js';
import {randomUUID} from 'node:crypto';
import Fastify from 'fastify';
import {z} from 'zod';
import {readFileSync} from 'node:fs';
import {Horizon,Keypair,Address,TransactionBuilder,scValToNative,rpc,type Transaction} from '@stellar/stellar-sdk';
import {database,chain,deployment,digest,type Database} from './runtime.js';
import {authRoutes,session,checkOrigin,allowedOrigin,origin} from './auth.js';
import {Id,Hash,wire,canonicalJson} from '../../../packages/schemas/src/index.js';
import {NETWORK,HORIZON_URL,ISSUER} from '../../../packages/config/src/index.js';
import {indexOnce} from '../../indexer/src/index.js';
import {trustlineReserve} from './reserve.js';
const horizon=new Horizon.Server(HORIZON_URL);
const params=(req:any)=>z.object({id:Id}).parse(req.params);
const addressParams=(req:any)=>z.object({address:z.string().regex(/^G[A-Z2-7]{55}$/)}).parse(req.params);
export function createApp(sql:Database=database()){
  const app=Fastify({bodyLimit:16384,logger:{level:'info',redact:['req.headers.authorization','req.headers.cookie','body','req.body']},disableRequestLogging:true,trustProxy:(_address,hop)=>hop<1,requestTimeout:30000});
  registerOpenApi(app);
  app.addHook('onRequest',async(req,reply)=>{
    reply.header('X-Content-Type-Options','nosniff').header('Referrer-Policy','same-origin');
    if(allowedOrigin(req.headers.origin))reply.header('Access-Control-Allow-Origin',req.headers.origin!).header('Vary','Origin').header('Access-Control-Allow-Credentials','true');
    if(req.method==='OPTIONS'){checkOrigin(req);reply.header('Access-Control-Allow-Methods','GET,POST,PATCH,OPTIONS').header('Access-Control-Allow-Headers','content-type,x-csrf-token,authorization').code(204).send();return;}
    const bucket=Math.floor(Date.now()/60000);
    const authAttempt=/^\/v1\/auth\/(challenge|verify)$/.test(req.url.split('?')[0]);
    const key=digest(`${req.ip}:${authAttempt?'auth-attempt':'general'}`);
    const [rate]=await sql`INSERT INTO rate_buckets(key,bucket,hits) VALUES(${key},${bucket},1) ON CONFLICT(key) DO UPDATE SET bucket=EXCLUDED.bucket,hits=CASE WHEN rate_buckets.bucket=EXCLUDED.bucket THEN rate_buckets.hits+1 ELSE 1 END RETURNING hits`;
    if(rate.hits>(authAttempt?15:180))throw Object.assign(new Error('RATE_LIMIT'),{statusCode:429});
  });
  app.setErrorHandler((caught,req,reply)=>{const error=caught instanceof Error?caught:new Error('INTERNAL_ERROR');const status=error instanceof z.ZodError?400:(error as any).statusCode??(/NotFound|#1\)/.test(error.message)?404:503);reply.code(status).send({error:{code:error instanceof z.ZodError?'VALIDATION_ERROR':error.message.split(':')[0],message:status>=500?'Service temporarily unavailable. Retry after checking network status.':error.message,requestId:req.id},...(error instanceof z.ZodError?{issues:error.issues.map(i=>({path:i.path,message:i.message}))}:{})});});
  const envelope=async(data:unknown)=>{const [cursor]=await sql`SELECT ledger,heartbeat,coverage_gap FROM indexer_cursors WHERE deployment_id=${deployment.deploymentId}`;return {data:wire(data),deploymentId:deployment.deploymentId,asOfLedger:Number(cursor?.ledger??deployment.deploymentLedger),indexedAt:cursor?.heartbeat??null,coverageGap:cursor?.coverage_gap??true,stale:!cursor||Date.now()-new Date(cursor.heartbeat).getTime()>600000};};
  app.get('/healthz',()=>({status:'ok',network:'testnet'}));
  app.get('/readyz',async(_req,reply)=>{await sql`SELECT 1`;await chain.verifyDeployment();const [cursor]=await sql`SELECT ledger,heartbeat,coverage_gap FROM indexer_cursors WHERE deployment_id=${deployment.deploymentId}`;const latest=await chain.server.getLatestLedger();const lag=latest.sequence-Number(cursor?.ledger??0);const indexStale=!cursor||Date.now()-new Date(cursor.heartbeat).getTime()>600000;const coverageGap=cursor?.coverage_gap??true;const ready=lag<=180&&!indexStale&&!coverageGap;reply.code(ready?200:503);return {ready,network:'testnet',indexLagLedgers:lag,asOfLedger:latest.sequence,indexStale,coverageGap};});
  app.get('/v1/config',()=>deployment);
  authRoutes(app,sql);preferenceRoutes(app,sql);
  app.get('/v1/wallets/:address/status',async(req)=>{
    const {address}=addressParams(req);
    let account;
    try{account=await horizon.loadAccount(address);}
    catch(e:any){if(e.response?.status===404)return {address,exists:false,hasTrustline:false,balances:[],usdcBalance:'0',reserve:null};throw e;}
    const trust=account.balances.find((b:any)=>b.asset_code==='USDC'&&b.asset_issuer===ISSUER);
    let reserve=null;
    if(!trust){
      const native=account.balances.find((b:any)=>b.asset_type==='native');
      if(!native)throw new Error('NATIVE_BALANCE_UNAVAILABLE');
      const page=await horizon.ledgers().order('desc').limit(1).call();
      const ledger=page.records[0];
      if(!ledger)throw new Error('LEDGER_RESERVE_UNAVAILABLE');
      reserve=trustlineReserve({xlmBalance:native.balance,sellingLiabilities:'selling_liabilities' in native?native.selling_liabilities??'0':'0',subentryCount:account.subentry_count??0,sponsoringCount:account.num_sponsoring??0,sponsoredCount:account.num_sponsored??0,baseReserveStroops:ledger.base_reserve_in_stroops,feeStroops:1000,ledger:ledger.sequence});
    }
    return {address,exists:true,balances:account.balances,hasTrustline:!!trust,usdcBalance:trust?.balance??'0',sequence:account.sequence,subentryCount:account.subentry_count,reserve};
  });
  app.get('/v1/funding/usdc',()=>({network:'testnet',issuer:ISSUER,url:'https://faucet.circle.com/',instructions:'Establish the official USDC trustline first. Select USDC and Stellar Testnet at Circle’s public faucet, then enter your public address. A submitted request is not an on-chain balance; refresh and verify receipt. Circle controls limits and availability. Friendbot supplies XLM only.'}));
  app.post('/v1/funding/xlm',async(req)=>{checkOrigin(req);const {address}=z.object({address:z.string().regex(/^G[A-Z2-7]{55}$/)}).strict().parse(req.body);Keypair.fromPublicKey(address);try{await horizon.loadAccount(address);return {status:'ALREADY_FUNDED'};}catch(e:any){if(e.response?.status!==404)throw e;}const result=await fetch(`https://friendbot.stellar.org/?addr=${address}`,{signal:AbortSignal.timeout(25000)});if(!result.ok)throw new Error('FRIENDBOT_UNAVAILABLE');await horizon.loadAccount(address);return {status:'FUNDED_XLM',address};});
  const pageSchema=z.object({limit:z.coerce.number().int().min(1).max(100).default(24),cursor:z.coerce.number().int().min(0).max(100000).default(0),search:z.string().max(100).optional(),provider:z.string().max(56).optional(),buyer:z.string().max(56).optional(),owner:z.string().max(56).optional(),agent:z.string().max(56).optional(),status:z.enum(['1','2','3']).optional(),template:z.enum(['1','2']).optional(),sort:z.enum(['newest','price']).default('newest'),active:z.enum(['true','false']).optional(),maxPriceAtomic:z.string().regex(/^(0|[1-9][0-9]{0,17})$/).optional(),freshness:z.enum(['fresh','stale']).optional(),funding:z.enum(['Direct','Vault']).optional()}).strict();
  for(const [route,kind]of [['services','service'],['jobs','job'],['vaults','vault'],['providers','provider']] as const){
    app.get(`/v1/${route}`,async(req)=>{const q=pageSchema.parse(req.query);if(kind!=='service'&&(q.maxPriceAtomic||q.freshness))throw Object.assign(new Error('SERVICE_FILTER_ONLY'),{statusCode:400});if(kind!=='job'&&q.funding)throw Object.assign(new Error('JOB_FILTER_ONLY'),{statusCode:400});const rows=await sql`
      SELECT o.*,m.data AS metadata,m.canonical AS metadata_canonical,m.hash AS metadata_hash,sn.data AS snapshot,
        CASE WHEN o.kind='provider' THEN (SELECT count(*)::text FROM chain_objects s WHERE s.deployment_id=o.deployment_id AND s.kind='service' AND s.data->>'provider'=o.id) END AS service_count,
        CASE WHEN o.kind='provider' THEN (SELECT count(*)::text FROM chain_objects s WHERE s.deployment_id=o.deployment_id AND s.kind='service' AND s.data->>'provider'=o.id AND s.data->>'active'='true') END AS active_service_count
      FROM chain_objects o
      LEFT JOIN public_metadata m ON m.hash=COALESCE(o.data->'terms'->'metadata_hash'->>'$bytes',o.data->'metadata_hash'->>'$bytes')
        AND (o.kind<>'provider' OR m.owner=o.id)
      LEFT JOIN chain_objects sn ON o.kind='service' AND sn.deployment_id=o.deployment_id AND sn.kind='snapshot' AND sn.id=(o.id || ':' || (o.data->>'latest'))
      WHERE o.deployment_id=${deployment.deploymentId} AND o.kind=${kind}
      AND (${q.provider??null}::text IS NULL OR COALESCE(o.data->>'provider',o.data->'terms'->>'provider')=${q.provider??null})
      AND (${q.buyer??null}::text IS NULL OR o.data->'terms'->>'buyer'=${q.buyer??null})
      AND (${q.owner??null}::text IS NULL OR o.data->>'owner'=${q.owner??null})
      AND (${q.agent??null}::text IS NULL OR COALESCE(o.data->>'agent',o.data->'terms'->'funding'->'values'->>2)=${q.agent??null})
      AND (${q.status??null}::text IS NULL OR o.data->>'status'=${q.status??null})
      AND (${q.funding??null}::text IS NULL OR o.data->'terms'->'funding'->>'tag'=${q.funding??null})
      AND (${q.template??null}::text IS NULL OR o.data->'terms'->>'template_id'=${q.template??null})
      AND (${q.active??null}::text IS NULL OR o.data->>'active'=${q.active??null})
      AND (${q.search??null}::text IS NULL OR COALESCE(m.data->>'title','') ILIKE ${'%'+(q.search??'')+'%'})
      AND (${q.maxPriceAtomic??null}::numeric IS NULL OR (o.data->'terms'->>'price')::numeric <= ${q.maxPriceAtomic??null}::numeric)
      AND (${q.freshness??null}::text IS NULL OR (${q.freshness??null}='fresh' AND sn.data IS NOT NULL AND (sn.data->'data'->>'observed_at')::numeric + (o.data->'terms'->>'max_age')::numeric >= EXTRACT(EPOCH FROM NOW())) OR (${q.freshness??null}='stale' AND (sn.data IS NULL OR (sn.data->'data'->>'observed_at')::numeric + (o.data->'terms'->>'max_age')::numeric < EXTRACT(EPOCH FROM NOW()))))
      ORDER BY CASE WHEN ${q.sort}='price' THEN (o.data->'terms'->>'price')::numeric END ASC NULLS LAST,
        CASE WHEN ${kind}='provider' THEN (o.data->>'created_at')::numeric ELSE o.id::numeric END DESC,o.id DESC LIMIT ${q.limit+1} OFFSET ${q.cursor}`;
      return {...await envelope(rows.slice(0,q.limit).map(r=>({...r.data,metadata:kind==='provider'?(r.metadata && r.metadata.kind==='provider' && r.metadata.address===r.id && canonicalJson(r.metadata)===r.metadata_canonical && digest(r.metadata_canonical)===r.metadata_hash?r.metadata:null):r.metadata??null,...(kind==='service'?{snapshot:r.snapshot??null}:{}),...(kind==='provider'?{serviceCount:r.service_count,activeServiceCount:r.active_service_count}:{})}))),nextCursor:rows.length>q.limit?q.cursor+q.limit:null};});
  }
  app.get('/v1/services/:id',async(req)=>{const {id}=params(req);const service=await chain.getService(BigInt(id));const [m]=await sql`SELECT data FROM public_metadata WHERE hash=${Buffer.from(service.terms.metadata_hash).toString('hex')}`;return envelope({...service,metadata:m?.data??null,snapshot:service.latest>0n?await chain.getSnapshot(BigInt(id),service.latest):null});});
  app.get('/v1/services/:id/snapshots',async(req)=>{
    const {id}=params(req);
    const q=z.object({limit:z.coerce.number().int().min(1).max(100).default(24),beforeVersion:Id.optional()}).strict().parse(req.query);
    const rows=await sql`SELECT data FROM chain_objects WHERE deployment_id=${deployment.deploymentId} AND kind='snapshot' AND split_part(id,':',1)=${id}
      AND (${q.beforeVersion??null}::numeric IS NULL OR (data->'data'->>'version')::numeric < ${q.beforeVersion??null}::numeric)
      ORDER BY (data->'data'->>'version')::numeric DESC LIMIT ${q.limit+1}`;
    const page=rows.slice(0,q.limit);
    return {...await envelope(page.map(r=>r.data)),nextBeforeVersion:rows.length>q.limit?String(page[page.length-1].data.data.version):null};
  });
  app.post('/v1/quotes',async(req)=>{const body=z.object({serviceId:Id,threshold:Id}).strict().parse(req.body);return {data:wire(await chain.quote(BigInt(body.serviceId),BigInt(body.threshold))),deploymentId:deployment.deploymentId,source:'AUTHORITATIVE_RPC'};});
  app.get('/v1/jobs/:id',async(req)=>{const {id}=params(req);return {...await envelope(await chain.getJob(BigInt(id))),source:'AUTHORITATIVE_RPC'};});
  app.get('/v1/jobs/:id/telemetry',async(req)=>{const {id}=params(req);const [row]=await sql`SELECT provider,stage,tx_hash,updated_at FROM provider_job_telemetry WHERE deployment_id=${deployment.deploymentId} AND job_id=${id}`;return {jobId:id,source:'PROVIDER_REPORTED',stage:row?.stage??null,provider:row?.provider??null,txHash:row?.tx_hash??null,updatedAt:row?.updated_at??null,fresh:!!row&&Date.now()-new Date(row.updated_at).getTime()<90000};});
  app.get('/v1/vaults/:id',async(req)=>{const {id}=params(req);return {...await envelope(await chain.getVault(BigInt(id))),source:'AUTHORITATIVE_RPC'};});
  app.post('/v1/vaults/:id/policy-probe',async(req,reply)=>{
    reply.header('Cache-Control','no-store');
    const {id}=params(req);
    const owner=await session(sql,req,true);
    const body=z.object({serviceId:Id,threshold:Id}).strict().parse(req.body);
    const vault=await chain.getVault(BigInt(id));
    if(vault.owner!==owner.address)throw Object.assign(new Error('FORBIDDEN'),{statusCode:403});
    const serviceId=BigInt(body.serviceId),threshold=BigInt(body.threshold);
    if(vault.allowed.includes(serviceId))throw Object.assign(new Error('SERVICE_IS_ALLOWED'),{statusCode:400});
    const ledger=await chain.ledger();
    if(vault.revoked||vault.expires_at<=ledger.timestamp)throw Object.assign(new Error('VAULT_INACTIVE'),{statusCode:409});
    const service=await chain.getService(serviceId);
    const quote=await chain.quote(serviceId,threshold);
    const providerBalance=async()=>{
      const account=await horizon.loadAccount(service.provider);
      const balance=account.balances.find((entry:any)=>entry.asset_code==='USDC'&&entry.asset_issuer===ISSUER)?.balance;
      if(balance===undefined)throw new Error('PROVIDER_USDC_BALANCE_UNAVAILABLE');
      if(!/^[0-9]+\.[0-9]{7}$/.test(balance))throw new Error('PROVIDER_USDC_BALANCE_INVALID');
      return (BigInt(balance.replace('.',''))).toString();
    };
    const before={vault:wire(vault),accounting:wire(await chain.getAccounting()),counters:wire(await chain.getCounters()),providerUsdcAtomic:await providerBalance()};
    const tx=await chain.transaction('create_agent_job',{id:BigInt(id),quote:{service_id:quote.service_id,snapshot_version:quote.snapshot_version,root:quote.root,scope_tag:quote.scope_tag,template_id:quote.template_id,threshold:quote.threshold,price:quote.price,valid_until:quote.valid_until}},vault.agent);
    const simulation=await chain.server.simulateTransaction(tx);
    const rejection=rpc.Api.isSimulationError(simulation)?simulation.error:'';
    const after={vault:wire(await chain.getVault(BigInt(id))),accounting:wire(await chain.getAccounting()),counters:wire(await chain.getCounters()),providerUsdcAtomic:await providerBalance()};
    const unchanged=JSON.stringify(before)===JSON.stringify(after);
    if(!/Error\(Contract, #16\)/.test(rejection)||!unchanged)throw Object.assign(new Error(!unchanged?'CONCURRENT_CHAIN_STATE_CHANGED':'UNEXPECTED_POLICY_RESULT'),{statusCode:409});
    return {source:'TESTNET_RPC_SIMULATION',submitted:false,transactionHash:null,vaultId:id,serviceId:body.serviceId,threshold:body.threshold,contractError:'ServiceDenied',contractErrorCode:16,rawRejection:rejection,unchanged,provider:service.provider,before,after,asOfLedger:(await chain.server.getLatestLedger()).sequence};
  });
  app.get('/v1/providers/:address',async(req)=>{const {address}=addressParams(req);const provider=await chain.getProvider(address);const [metadata]=await sql`SELECT data,canonical,hash FROM public_metadata WHERE hash=${Buffer.from(provider.metadata_hash).toString('hex')} AND owner=${address}`;return envelope({...provider,metadata:metadata && metadata.data.kind==='provider' && metadata.data.address===address && canonicalJson(metadata.data)===metadata.canonical && digest(metadata.canonical)===metadata.hash?metadata.data:null});});
  app.get('/v1/providers/:address/stats',async(req)=>{const {address}=addressParams(req);
    const [totals]=await sql`SELECT
      count(*) FILTER(WHERE kind='service' AND data->>'active'='true')::text AS active_services,
      count(*) FILTER(WHERE kind='job' AND data->>'status'='1')::text AS pending_jobs,
      count(*) FILTER(WHERE kind='job' AND data->>'status'='2')::text AS settled_jobs,
      COALESCE(sum((data->'terms'->>'price')::numeric) FILTER(WHERE kind='job' AND data->>'status'='2'),0)::text AS gross_settled_atomic,
      COALESCE(sum((data->'terms'->>'payout')::numeric) FILTER(WHERE kind='job' AND data->>'status'='2'),0)::text AS net_earned_atomic
      FROM chain_objects WHERE deployment_id=${deployment.deploymentId}
      AND ((kind='service' AND data->>'provider'=${address}) OR (kind='job' AND data->'terms'->>'provider'=${address}))`;
    const days=await sql`SELECT to_char(to_timestamp((data->'terms'->>'created_at')::numeric) AT TIME ZONE 'UTC','YYYY-MM-DD') AS day,
      sum((data->'terms'->>'payout')::numeric)::text AS payout_atomic
      FROM chain_objects WHERE deployment_id=${deployment.deploymentId} AND kind='job'
      AND data->'terms'->>'provider'=${address} AND data->>'status'='2'
      GROUP BY 1 ORDER BY day DESC LIMIT 7`;
    return envelope({...totals,payoutDays:days.reverse()});});
  app.get('/v1/providers/:address/earnings',async(req)=>{const {address}=addressParams(req);
    const q=z.object({serviceId:Id.optional(),window:z.enum(['all','7d','30d','90d']).default('all')}).strict().parse(req.query);
    const days=q.window==='all'?null:Number(q.window.slice(0,-1));
    const cutoff=days===null?null:Math.floor(Date.now()/1000)-days*86400;
    const filter=sql`deployment_id=${deployment.deploymentId} AND kind='job'
      AND data->'terms'->>'provider'=${address}
      AND (${q.serviceId??null}::text IS NULL OR data->'terms'->>'service_id'=${q.serviceId??null})
      AND (${cutoff}::numeric IS NULL OR (data->'terms'->>'created_at')::numeric>=${cutoff})`;
    const [totals]=await sql`SELECT
      count(*) FILTER(WHERE data->>'status'='1')::text AS pending_jobs,
      count(*) FILTER(WHERE data->>'status'='2')::text AS settled_jobs,
      count(*) FILTER(WHERE data->>'status'='3')::text AS refunded_jobs,
      COALESCE(sum((data->'terms'->>'price')::numeric) FILTER(WHERE data->>'status'='2'),0)::text AS gross_settled_atomic,
      COALESCE(sum((data->'terms'->>'fee')::numeric) FILTER(WHERE data->>'status'='2'),0)::text AS protocol_fee_atomic,
      COALESCE(sum((data->'terms'->>'payout')::numeric) FILTER(WHERE data->>'status'='2'),0)::text AS net_earned_atomic
      FROM chain_objects WHERE ${filter}`;
    const chart=await sql`SELECT to_char(to_timestamp((data->'terms'->>'created_at')::numeric) AT TIME ZONE 'UTC','YYYY-MM-DD') AS day,
      sum((data->'terms'->>'payout')::numeric)::text AS payout_atomic
      FROM chain_objects WHERE ${filter} AND data->>'status'='2'
      GROUP BY 1 ORDER BY day DESC LIMIT 14`;
    const recent=await sql`SELECT data FROM chain_objects WHERE ${filter} AND data->>'status'='2'
      ORDER BY (data->'terms'->>'created_at')::numeric DESC,id::numeric DESC LIMIT 100`;
    return envelope({...totals,serviceId:q.serviceId??null,window:q.window,payoutDays:chart.reverse(),recentSettlements:recent.map(row=>row.data),historyLimit:100,chartDayLimit:14});});
  app.get('/v1/providers/:address/presence',async(req)=>{const {address}=addressParams(req);const [row]=await sql`SELECT last_seen FROM provider_presence WHERE deployment_id=${deployment.deploymentId} AND address=${address}`;return {address,online:!!row&&Date.now()-new Date(row.last_seen).getTime()<90000,lastSeen:row?.last_seen??null,source:'PROVIDER_REPORTED'};});
  app.get('/v1/jobs/:id/receipt',async(req)=>{const {id}=params(req);const receipt=await chain.verifyReceipt(BigInt(id));if(!receipt.chainTerminal)throw Object.assign(new Error('JOB_NOT_TERMINAL'),{statusCode:409});const rows=await sql`SELECT tx_hash,ledger,data FROM chain_events WHERE deployment_id=${deployment.deploymentId} AND data->'data'->>'id'=${id} AND data->'data'->>'kind' IN ('job_funded','settled','refunded') ORDER BY ledger`;return envelope({...receipt,transactions:rows,network:'testnet',asset:deployment.asset,circuit:deployment.circuit,vkHash:deployment.vkHash});});
  app.get('/v1/jobs/:id/proof',async(req)=>{const {id}=params(req);const [proof]=await sql`SELECT * FROM proof_bundles WHERE deployment_id=${deployment.deploymentId} AND job_id=${id}`;if(!proof)throw Object.assign(new Error('PROOF_BUNDLE_UNAVAILABLE'),{statusCode:404});return envelope(proof);});
  app.get('/v1/jobs/:id/events',async(req,reply)=>{const {id}=params(req);reply.hijack();reply.raw.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive',...(allowedOrigin(req.headers.origin)?{'Access-Control-Allow-Origin':req.headers.origin!,'Access-Control-Allow-Credentials':'true'}:{})});let count=0;const send=async()=>{try{const [row]=await sql`SELECT data,ledger FROM chain_objects WHERE deployment_id=${deployment.deploymentId} AND kind='job' AND id=${id}`;reply.raw.write(`id: ${row?.ledger??0}\nevent: chain\ndata: ${JSON.stringify({source:'INDEXED_CHAIN',data:row?.data??null})}\n\n`);}catch{reply.raw.write('event: degraded\ndata: {"error":"INDEX_UNAVAILABLE"}\n\n');}if(++count>=10)reply.raw.end();};await send();const timer=setInterval(()=>void send(),5000);reply.raw.on('close',()=>clearInterval(timer));});
  app.get('/v1/explorer/events',async(req)=>{const q=z.object({limit:z.coerce.number().int().min(1).max(100).default(50),cursor:z.coerce.number().int().min(0).default(0),kind:z.string().regex(/^[a-z_]{1,40}$/).optional(),search:z.string().max(100).optional()}).strict().parse(req.query);
    const mode=/^(0|[1-9][0-9]{0,19})$/.test(q.search??'')?'id':/^[a-f0-9]{64}$/i.test(q.search??'')?'hash':/^G[A-Z2-7]{55}$/i.test(q.search??'')?'address':'fragment';
    const needle=mode==='address'?(q.search??'').toUpperCase():q.search??'';
    const rows=await sql`
    SELECT e.* FROM chain_events e
    LEFT JOIN chain_objects o ON o.deployment_id=e.deployment_id AND o.id=(e.data->'data'->>'id') AND o.kind=CASE
      WHEN e.data->'data'->>'kind' IN ('job_funded','settled','refunded') THEN 'job'
      WHEN e.data->'data'->>'kind' IN ('vault','reserve','revoke','withdraw') THEN 'vault'
      WHEN e.data->'data'->>'kind' IN ('service','snapshot','price','active') THEN 'service'
      ELSE '' END
    WHERE e.deployment_id=${deployment.deploymentId}
    AND (${q.kind??null}::text IS NULL OR e.data->'data'->>'kind'=${q.kind??null})
    AND (${q.search??null}::text IS NULL
      OR (${mode}='id' AND e.data->'data'->>'id'=${needle})
      OR (${mode}='hash' AND lower(e.tx_hash)=lower(${needle}))
      OR (${mode}='address' AND ${needle} IN (e.data->'data'->>'address',o.data->'terms'->>'buyer',o.data->'terms'->>'provider',o.data->>'owner',o.data->>'agent',o.data->>'provider'))
      OR (${mode}='fragment' AND strpos(lower(concat_ws(' ',e.tx_hash,e.data->'data'->>'id',e.data->'data'->>'address',o.data->'terms'->>'buyer',o.data->'terms'->>'provider',o.data->>'owner',o.data->>'agent',o.data->>'provider')),lower(${needle}))>0))
    ORDER BY e.ledger DESC,e.id DESC LIMIT ${q.limit+1} OFFSET ${q.cursor}`;
    return {...await envelope(rows.slice(0,q.limit)),nextCursor:rows.length>q.limit?q.cursor+q.limit:null};});
  app.get('/v1/explorer/stats',async()=>{const [stats]=await sql`SELECT count(*) FILTER(WHERE kind='service' AND data->>'active'='true') AS services,count(*) FILTER(WHERE kind='job' AND data->>'status'='2') AS settled,count(*) FILTER(WHERE kind='job' AND data->>'status'='3') AS refunded,COALESCE(sum((data->'terms'->>'price')::numeric) FILTER(WHERE kind='job' AND data->>'status'='2'),0)::text AS volume_atomic FROM chain_objects WHERE deployment_id=${deployment.deploymentId}`;return envelope({...stats,accounting:await chain.getAccounting()});});
  const plain=(max:number)=>z.string().max(max).refine(value=>!/[<>]/.test(value),'HTML_MARKUP_NOT_ALLOWED');
  app.post('/v1/provider-metadata',async(req)=>{
    const s=await session(sql,req,true);
    const body=z.object({title:plain(100).trim().min(3),description:plain(2000).trim().min(1)}).strict().parse(req.body);
    const data={...body,kind:'provider',version:1,address:s.address,provenance:'PROVIDER_SELF_ATTESTED'};
    const canonical=canonicalJson(data),hash=digest(canonical);
    if(Buffer.byteLength(canonical)>8192)throw Object.assign(new Error('METADATA_TOO_LARGE'),{statusCode:400});
    await sql`INSERT INTO public_metadata(hash,owner,canonical,data) VALUES(${hash},${s.address},${canonical},${sql.json(data)}) ON CONFLICT(hash) DO NOTHING`;
    return {hash,canonical};
  });
  const scope=z.object({version:z.literal(1),template:z.union([z.literal(1),z.literal(2)]),unit:z.enum(['units','USD cents']),sku:plain(80).optional(),period:plain(80).optional(),slots:z.array(plain(64)).length(16)}).strict();
  const metadataSchema=z.object({title:z.string().min(3).max(100).refine(value=>!/[<>]/.test(value),'HTML_MARKUP_NOT_ALLOWED'),description:plain(2000),scope,scopeHash:Hash,provenance:z.literal('PROVIDER_SELF_ATTESTED_SYNTHETIC')}).strict();
  app.post('/v1/metadata',async(req)=>{const s=await session(sql,req,true);const data=metadataSchema.parse(req.body);const canonical=canonicalJson(data);if(Buffer.byteLength(canonical)>8192)throw Object.assign(new Error('METADATA_TOO_LARGE'),{statusCode:400});if(digest(`BlindSignal/scope/v1\n${canonicalJson(data.scope)}`)!==data.scopeHash)throw Object.assign(new Error('SCOPE_HASH_MISMATCH'),{statusCode:400});const hash=digest(canonical);await sql`INSERT INTO public_metadata(hash,owner,canonical,data) VALUES(${hash},${s.address},${canonical},${sql.json(data)}) ON CONFLICT(hash) DO NOTHING`;return {hash,canonical};});
  app.get('/v1/metadata/:hash',async(req)=>{const {hash}=z.object({hash:Hash}).parse(req.params);const [m]=await sql`SELECT * FROM public_metadata WHERE hash=${hash}`;if(!m||digest(m.canonical)!==hash)throw Object.assign(new Error('METADATA_NOT_FOUND'),{statusCode:404});return m;});
  app.post('/v1/provider/heartbeat',async(req)=>{const s=await session(sql,req,true);await sql`INSERT INTO provider_presence(deployment_id,address) VALUES(${deployment.deploymentId},${s.address}) ON CONFLICT(deployment_id,address) DO UPDATE SET last_seen=now()`;return {source:'PROVIDER_REPORTED',online:true};});
  app.get('/v1/providers/:address/inbox',async(req)=>{const {address}=addressParams(req);const s=await session(sql,req);if(s.address!==address)throw Object.assign(new Error('FORBIDDEN'),{statusCode:403});
    const q=z.object({limit:z.coerce.number().int().min(1).max(100).default(24),cursor:z.coerce.number().int().min(0).max(100000).default(0)}).strict().parse(req.query);
    const rows=await sql`SELECT o.data,t.stage,t.tx_hash,t.updated_at FROM chain_objects o
      LEFT JOIN provider_job_telemetry t ON t.deployment_id=o.deployment_id AND t.job_id=o.id AND t.provider=${address}
      WHERE o.deployment_id=${deployment.deploymentId} AND o.kind='job' AND o.data->'terms'->>'provider'=${address} AND o.data->>'status'='1'
      ORDER BY o.id::numeric DESC LIMIT ${q.limit+1} OFFSET ${q.cursor}`;
    const data=rows.slice(0,q.limit).map(row=>({job:row.data,report:{source:'PROVIDER_REPORTED',stage:row.stage??null,txHash:row.tx_hash??null,updatedAt:row.updated_at?new Date(row.updated_at).toISOString():null,fresh:!!row.updated_at&&Date.now()-new Date(row.updated_at).getTime()<90000}}));
    return {...await envelope(data),nextCursor:rows.length>q.limit?q.cursor+q.limit:null};});
  app.get('/v1/transactions/:hash',async(req,reply)=>{
    reply.header('Cache-Control','no-store');
    const {hash}=z.object({hash:Hash}).parse(req.params);
    let t;
    try{t=await chain.server.getTransaction(hash);}catch{/* Horizon may still have a confirmed record during an RPC outage. */}
    const ledgerClosedAt=async(ledger:number)=>{
      try{
        const response=await fetch(`${HORIZON_URL}/ledgers/${ledger}`,{signal:AbortSignal.timeout(10000)});
        if(response.ok){const row=await response.json() as {closed_at?:unknown};if(typeof row.closed_at==='string'&&!Number.isNaN(Date.parse(row.closed_at)))return new Date(row.closed_at).toISOString();}
      }catch{/* Preserve the confirmed status if Horizon's ledger time is unavailable. */}
      return null;
    };
    if(t?.status==='SUCCESS'||t?.status==='FAILED'){
      const closedAtUtc=await ledgerClosedAt(t.ledger);
      return {hash,status:t.status,statusSource:'TESTNET_RPC',ledger:t.ledger,closedAtUtc,timeSource:closedAtUtc?'TESTNET_HORIZON_LEDGER':null};
    }
    if(t&&t.status!=='NOT_FOUND')return {hash,status:t.status,statusSource:'TESTNET_RPC',ledger:null,closedAtUtc:null,timeSource:null};
    let historical:Response;
    try{historical=await fetch(`${HORIZON_URL}/transactions/${hash}`,{signal:AbortSignal.timeout(10000)});}catch{if(!t)throw new Error('TRANSACTION_SOURCES_UNAVAILABLE');return {hash,status:'NOT_FOUND',statusSource:'TESTNET_RPC',ledger:null,closedAtUtc:null,timeSource:null};}
    if(historical.status===404){if(!t)throw new Error('TESTNET_RPC_UNAVAILABLE');return {hash,status:'NOT_FOUND',statusSource:'TESTNET_RPC_AND_HORIZON',ledger:null,closedAtUtc:null,timeSource:null};}
    if(!historical.ok){if(!t)throw new Error('TRANSACTION_SOURCES_UNAVAILABLE');return {hash,status:'NOT_FOUND',statusSource:'TESTNET_RPC',ledger:null,closedAtUtc:null,timeSource:null};}
    const transaction=await historical.json() as {hash?:unknown;successful?:unknown;ledger?:unknown};
    if(transaction.hash!==hash||typeof transaction.successful!=='boolean'||typeof transaction.ledger!=='number'||!Number.isSafeInteger(transaction.ledger)||transaction.ledger<=0)throw new Error('HORIZON_TRANSACTION_INVALID');
    const closedAtUtc=await ledgerClosedAt(transaction.ledger);
    return {hash,status:transaction.successful?'SUCCESS':'FAILED',statusSource:'TESTNET_HORIZON_TRANSACTION',ledger:transaction.ledger,closedAtUtc,timeSource:closedAtUtc?'TESTNET_HORIZON_LEDGER':null};
  });
  app.post('/v1/transactions/observe',async(req)=>{checkOrigin(req);const {hash}=z.object({hash:Hash}).strict().parse(req.body);const t=await chain.server.getTransaction(hash);if(t.status!=='SUCCESS')return {hash,status:t.status};const tx=TransactionBuilder.fromXDR(t.envelopeXdr.toXDR('base64'),NETWORK) as Transaction;const op=tx.operations[0];if(op.type!=='invokeHostFunction'||op.func.type!=='hostFunctionTypeInvokeContract'||Address.fromScAddress(op.func.invokeContract.contractAddress).toString()!==deployment.protocolId)throw Object.assign(new Error('FOREIGN_TRANSACTION'),{statusCode:400});const inserted=await sql`INSERT INTO transactions(deployment_id,hash,status,ledger,data) VALUES(${deployment.deploymentId},${hash},'SUCCESS',${t.ledger},'{}') ON CONFLICT DO NOTHING RETURNING hash`;
    let indexed=false;
    const [cursor]=await sql`SELECT ledger FROM indexer_cursors WHERE deployment_id=${deployment.deploymentId}`;
    if(inserted.length||Number(cursor?.ledger??0)<t.ledger){
      const worker=randomUUID();const lease=await sql`INSERT INTO worker_leases(deployment_id,operation,worker,expires_at) VALUES(${deployment.deploymentId},'index',${worker},now()+interval '4 minutes') ON CONFLICT(deployment_id,operation) DO UPDATE SET worker=EXCLUDED.worker,expires_at=EXCLUDED.expires_at,attempts=worker_leases.attempts+1 WHERE worker_leases.expires_at<now() RETURNING worker`;
      if(lease.length){try{await indexOnce(sql);indexed=true;}finally{await sql`DELETE FROM worker_leases WHERE deployment_id=${deployment.deploymentId} AND operation='index' AND worker=${worker}`;}}
    }
    return {hash,status:t.status,ledger:t.ledger,indexed};});
  app.post('/internal/index',async(req)=>{
    const token=req.headers.authorization;if(!process.env.CRON_SECRET||token!==`Bearer ${process.env.CRON_SECRET}`)throw Object.assign(new Error('FORBIDDEN'),{statusCode:403});
    const worker=randomUUID();
    const lease=await sql`INSERT INTO worker_leases(deployment_id,operation,worker,expires_at) VALUES(${deployment.deploymentId},'index',${worker},now()+interval '4 minutes') ON CONFLICT(deployment_id,operation) DO UPDATE SET worker=EXCLUDED.worker,expires_at=EXCLUDED.expires_at,attempts=worker_leases.attempts+1 WHERE worker_leases.expires_at<now() RETURNING worker`;
    if(!lease.length)return {status:'INDEXER_ALREADY_RUNNING'};
    try{return await indexOnce(sql);}finally{await sql`DELETE FROM worker_leases WHERE deployment_id=${deployment.deploymentId} AND operation='index' AND worker=${worker}`;}
  });
  agentRunRoutes(app,sql);
  app.addHook('onClose',()=>sql.end());return app;
}
