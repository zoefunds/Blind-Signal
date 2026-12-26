import {Address,TransactionBuilder,scValToNative,type Transaction} from '@stellar/stellar-sdk';
import {chain,database,deployment,digest,type Database} from '../../api/src/runtime.js';
import {NETWORK} from '../../../packages/config/src/index.js';
import {wire} from '../../../packages/schemas/src/index.js';
import type {Job,Service} from '../../../packages/contracts/src/types.js';
export async function indexOnce(sql:Database){
  await chain.verifyDeployment();const d=deployment.deploymentId;
  const [saved]=await sql`SELECT * FROM indexer_cursors WHERE deployment_id=${d}`;
  let events;
  let gap=Boolean(saved?.coverage_gap);
  const filters=[{type:'contract' as const,contractIds:[deployment.protocolId]}];
  const startLedger=saved ? Number(saved.ledger) : deployment.deploymentLedger;
  try {
    events=await chain.server.getEvents({filters,limit:100,...(saved?.cursor?{cursor:saved.cursor}:{startLedger})});
  } catch (error) {
    // RPC may reject with a plain JSON object rather than an Error instance.
    const message=error && typeof error==='object' && 'message' in error ? String(error.message) : String(error);
    const range=/startLedger must be within the ledger range: (\d+) - (\d+)/i.exec(message);
    if (!range) throw error;
    const oldest=Number(range[1]), latest=Number(range[2]);
    if (!Number.isSafeInteger(oldest) || !Number.isSafeInteger(latest) || oldest>latest) throw error;
    // A checkpoint above the reported tip is not a history-retention gap.
    if (!saved?.cursor && startLedger>latest) throw error;
    gap=true;
    events=await chain.server.getEvents({filters,limit:100,startLedger:oldest});
  }
  const c=await chain.getCounters();
  if(c.services>1000n||c.jobs>1000n||c.vaults>1000n)throw new Error('BOUNDED_REBUILD_LIMIT_REQUIRES_PAGINATED_OPERATOR_REBUILD');
  const objects:Array<{kind:string,id:string,data:unknown}>=[];const owners=new Set<string>();
  for(let i=1n;i<=c.services;i++){const s=await chain.getService(i);objects.push({kind:'service',id:i.toString(),data:s});owners.add(s.provider);
    if(s.latest>1000n)throw new Error('SNAPSHOT_REBUILD_LIMIT');for(let v=1n;v<=s.latest;v++)objects.push({kind:'snapshot',id:`${i}:${v}`,data:await chain.getSnapshot(i,v)});
  }
  for(let i=1n;i<=c.jobs;i++)objects.push({kind:'job',id:i.toString(),data:await chain.getJob(i)});
  for(let i=1n;i<=c.vaults;i++)objects.push({kind:'vault',id:i.toString(),data:await chain.getVault(i)});
  for(const event of events.events){const parsed=chain.abi.parseEvent(event.topic,event.value);if(parsed?.name==='ProviderChanged')owners.add(parsed.data.address);}
  for(const owner of owners)objects.push({kind:'provider',id:owner,data:await chain.read('get_provider',{address:owner})});
  objects.push({kind:'accounting',id:'global',data:await chain.getAccounting()});
  const bundles:Array<{id:string,digest:string,bundle:unknown,hash:string}>=[];
  for(const event of events.events){
    const parsed=chain.abi.parseEvent(event.topic,event.value);if(parsed?.name!=='Changed'||parsed.data.kind!=='settled')continue;
    const tx=await chain.server.getTransaction(event.txHash);if(tx.status!=='SUCCESS')continue;
    const envelope=TransactionBuilder.fromXDR(tx.envelopeXdr.toXDR('base64'),NETWORK) as Transaction;
    const operation=envelope.operations[0];if(operation.type!=='invokeHostFunction'||operation.func.type!=='hostFunctionTypeInvokeContract')continue;
    const invocation=operation.func.invokeContract;if(Address.fromScAddress(invocation.contractAddress).toString()!==deployment.protocolId||invocation.functionName.toString()!=='settle_job')continue;
    const id=BigInt(scValToNative(invocation.args[0])),proof=Buffer.from(scValToNative(invocation.args[1])),signals=(scValToNative(invocation.args[2]) as Uint8Array[]).map(b=>Buffer.from(b));
    const proofDigest=digest(Buffer.concat([Buffer.from('BlindSignal/proof/v1'),proof,...signals]));const job=await chain.getJob(id);
    if(job.status!==2||Buffer.from(job.proof_digest!).toString('hex')!==proofDigest)throw new Error('PROOF_DIGEST_MISMATCH');
    bundles.push({id:id.toString(),digest:proofDigest,hash:event.txHash,bundle:{proofHex:proof.toString('hex'),signalsHex:signals.map(b=>b.toString('hex')),publicSignals:signals.map(b=>BigInt('0x'+b.toString('hex')).toString()),vkHash:deployment.vkHash}});
  }
  // A full page may have more events behind its cursor. Do not report the RPC's
  // latest ledger as indexed until the final (short) page has been consumed.
  const backlog=events.events.length===100;
  const checkpointLedger=backlog?Number(events.events[events.events.length-1].ledger):events.latestLedger;
  if(backlog&&!events.cursor)throw new Error('INDEX_PAGE_CURSOR_MISSING');
  await sql.begin(async tx=>{
    for(const obj of objects)await tx`INSERT INTO chain_objects(deployment_id,kind,id,data,ledger) VALUES(${d},${obj.kind},${obj.id},${tx.json(wire(obj.data))},${events.latestLedger}) ON CONFLICT(deployment_id,kind,id) DO UPDATE SET data=EXCLUDED.data,ledger=EXCLUDED.ledger,indexed_at=now()`;
    for(const event of events.events)await tx`INSERT INTO chain_events(deployment_id,id,tx_hash,ledger,data) VALUES(${d},${event.id},${event.txHash},${event.ledger},${tx.json(wire(chain.abi.parseEvent(event.topic,event.value)??{unknown:true}))}) ON CONFLICT DO NOTHING`;
    for(const bundle of bundles)await tx`INSERT INTO proof_bundles(deployment_id,job_id,digest,bundle,tx_hash) VALUES(${d},${bundle.id},${bundle.digest},${tx.json(wire(bundle.bundle))},${bundle.hash}) ON CONFLICT(deployment_id,job_id) DO NOTHING`;
    await tx`INSERT INTO indexer_cursors(deployment_id,cursor,ledger,coverage_gap) VALUES(${d},${events.cursor},${checkpointLedger},${gap}) ON CONFLICT(deployment_id) DO UPDATE SET cursor=EXCLUDED.cursor,ledger=EXCLUDED.ledger,coverage_gap=EXCLUDED.coverage_gap,heartbeat=now()`;
  });
  return {objects:objects.length,events:events.events.length,ledger:checkpointLedger,latestLedger:events.latestLedger,cursor:events.cursor,backlog,coverageGap:gap};
}
if(process.argv[1]?.endsWith('/indexer/src/index.ts')){const sql=database();try{let watching=true;while(watching){console.log(JSON.stringify(await indexOnce(sql)));watching=process.argv.includes('--watch');if(watching)await new Promise(r=>setTimeout(r,10000));}}finally{await sql.end();}}
