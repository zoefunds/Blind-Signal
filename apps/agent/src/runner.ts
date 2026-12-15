import {identity,json} from '../../../scripts/testnet-lib.mjs';
import {deployment} from '../../../scripts/protocol-lib.js';
import {BlindSignalClient} from '../../../packages/sdk/src/index.ts';
import {TransactionBuilder,type Transaction} from '@stellar/stellar-sdk';
import {randomBytes} from 'node:crypto';
const argv=process.argv.slice(2);const option=(name:string)=>argv[argv.indexOf(name)+1];
if(!argv.includes('--vault')||!/^\d+$/.test(option('--vault')))throw new Error('Usage: pnpm agent:run --vault <id> --objective inventory|revenue');
const id=BigInt(option('--vault')),objective=argv.includes('--objective')?option('--objective'):'inventory';if(!['inventory','revenue'].includes(objective))throw new Error('OBJECTIVE_NOT_ALLOWED');
const key=identity('agent'),run=randomBytes(8).toString('hex');
const client=new BlindSignalClient(deployment,{publicKey:key.publicKey(),networkPassphrase:deployment.networkPassphrase,signTransaction:async xdr=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(key);return tx.toXDR();}});
const trace:object[]=[];const record=(stage:string,fields:object={})=>{trace.push({stage,...fields});json(`docs/evidence/agent-run-${run}.json`,{run,deploymentId:deployment.deploymentId,vaultId:String(id),planner:'DETERMINISTIC',trace});console.log(JSON.stringify({stage,...fields}));};
const vault=await client.getVault(id),ledger=await client.ledger();if(vault.agent!==key.publicKey()||vault.revoked||vault.expires_at<=ledger.timestamp)throw new Error('AGENT_POLICY_DENIED');record('POLICY_VALIDATED');
let selected:{serviceId:bigint;threshold:bigint}|undefined;
for(const sid of vault.allowed){const s=await client.getService(sid);if(s.active&&s.terms.template_id===(objective==='inventory'?1:2)&&s.terms.price<=vault.per_job_max&&s.terms.price<=vault.available&&vault.gross_reserved_ever+s.terms.price<=vault.gross_cap){selected={serviceId:sid,threshold:s.terms.thresholds.find(t=>t===(objective==='inventory'?500n:1000000n))??s.terms.thresholds[0]};break;}}
if(!selected)throw new Error('NO_POLICY_COMPLIANT_SERVICE');record('SERVICE_SELECTED',{serviceId:String(selected.serviceId),threshold:String(selected.threshold)});
const quote=await client.quote(selected.serviceId,selected.threshold);const {expiresAt,fee,payout,asOfLedger,...terms}=quote;
const result=await client.mutate<bigint>('create_agent_job',{id,quote:terms},hash=>record('SUBMITTED',{hash}));if(result.status!=='SUCCESS'){record('PENDING_RECONCILE_REQUIRED',{hash:result.hash});process.exit(2);}record('FUNDED',{jobId:String(result.result),hash:result.hash});
try{const job=await client.waitForJob(result.result,{timeoutMs:Math.min(Number(quote.expiresAt-ledger.timestamp)*1000+30000,900000)});record(job.status===2?'ANSWER_CONFIRMED':'REFUNDED',{answer:job.answer,jobId:String(result.result)});record('RECOMMENDATION',{text:job.status===2?(job.answer?'Threshold met in the committed synthetic snapshot. No external order placed.':'Threshold not met in the committed synthetic snapshot. No external order placed.'):'No settled answer; no recommendation issued.'});}catch{record('WAIT_TIMEOUT',{jobId:String(result.result),next:'Inspect job; refund after chain expiry. Never repeat unresolved purchase.'});process.exitCode=2;}
