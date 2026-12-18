import assert from 'node:assert/strict';
import {existsSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {groth16} from 'snarkjs';
import {Address} from '@stellar/stellar-sdk';
import {identity,json,read,openPrivate,server,build,rpc,nativeToScVal as sc,SAC} from './testnet-lib.mjs';
import {deployment,readChain,writeChain,ledgerNow,call} from './protocol-lib.js';
import {fieldBytes,encodeProof,hash} from '../packages/zk/encoding.mjs';
import type {Service,Snapshot,Quote,Job,Vault,Accounting} from '../packages/contracts/src/types.js';
const activePath='private/active-smoke.json';
if(existsSync(activePath)){
  const active=JSON.parse(readFileSync(activePath,'utf8')) as {run:string};
  throw new Error(`SMOKE_RUN_RECONCILIATION_REQUIRED:${active.run}: inspect recorded submission hashes and Testnet state before another run`);
}
const buyer=identity('buyer'),provider=identity('provider'),agent=identity('agent'),deployer=identity('deployer'),treasury=identity('treasury');
const services=JSON.parse(readFileSync('fixtures/services.json','utf8')) as Array<{key:string,id:string}>;
const run=randomBytes(5).toString('hex');
const cases:object[]=[];
const evidence=(name:string,extra:object={})=>{cases.push({name,status:'PASS',...extra});json(`docs/evidence/smoke-${run}.json`,{run,deploymentId:deployment.deploymentId,cases});json(activePath,{run,deploymentId:deployment.deploymentId,startedAtUtc:startedAt,lastCompleted:name});console.log('PASS',name);};
const startedAt=new Date().toISOString();
const invoke=async <T>(signer:typeof buyer,name:string,args:object,step:string)=>writeChain<T>(signer,name,args,`smoke-${run}-${step}`);
async function balances(){return Object.fromEntries(await Promise.all([['buyer',buyer.publicKey()],['provider',provider.publicKey()],['treasury',treasury.publicKey()],['escrow',deployment.protocolId]].map(async([role,address])=>[role,BigInt(await read(deployer,SAC,'balance',[sc(Address.fromString(address))]))])));}
async function invariant(){const a=await readChain<Accounting>('get_accounting');const b=await balances();assert.equal(b.escrow,a.available+a.pending);}
async function quote(key:string,threshold:bigint):Promise<Quote>{const id=BigInt(services.find(s=>s.key===key)!.id);const s=await readChain<Service>('get_service',{id});const snap=await readChain<Snapshot>('get_snapshot',{id,version:s.latest});return {service_id:id,snapshot_version:s.latest,root:snap.data.root,scope_tag:s.scope_tag,template_id:s.terms.template_id,threshold,price:s.terms.price,valid_until:(await ledgerNow())+120n};}
async function reject(name:string,signer:typeof buyer,method:string,args:object,code:number){
  const before=await balances(),accounting=await readChain<Accounting>('get_accounting');
  const sim=await server.simulateTransaction(await build(signer,call(method,args)));
  assert(rpc.Api.isSimulationError(sim),name);assert(String(sim.error).includes(`Error(Contract, #${code})`),`${name}: ${sim.error}`);
  assert.deepEqual(await balances(),before);assert.deepEqual(await readChain<Accounting>('get_accounting'),accounting);
  evidence(name,{kind:'SIMULATION_REJECTED_NOT_LEDGER_TRANSACTION',error:sim.error,balances:before});
}
async function proveAndSettle(id:bigint,key:string,expected:boolean,step:string){
  const job=await readChain<Job>('get_job',{id});assert.equal(job.status,1);
  const snapshot=openPrivate(`private/${key}-snapshot.enc.json`);
  assert.equal(snapshot.root,BigInt('0x'+Buffer.from(job.terms.snapshot.data.root).toString('hex')).toString());
  const input={...snapshot,threshold:job.terms.threshold.toString(),job_context:BigInt('0x'+Buffer.from(job.context).toString('hex')).toString()};
  const start=performance.now();const bundle=await groth16.fullProve(input,'circuits/build/threshold_sum_v1_js/threshold_sum_v1.wasm','circuits/build/threshold.zkey');const provingMs=Math.round(performance.now()-start);
  assert(await groth16.verify(JSON.parse(readFileSync('circuits/build/verification_key.json','utf8')),bundle.publicSignals,bundle.proof));
  const proof=encodeProof(bundle.proof),signals=bundle.publicSignals.map(fieldBytes);assert.equal(signals[0][31]===1,expected);
  const invalid=signals.map((b:Buffer)=>Buffer.from(b));invalid[1][31]^=1;
  await reject(`${step}-invalid-proof`,provider,'settle_job',{id,proof,signals:invalid},12);
  const before=await balances();await invoke(provider,'settle_job',{id,proof,signals},`${step}-settle`);const after=await balances();
  assert.equal(after.provider-before.provider,4_900_000n);assert.equal(after.treasury-before.treasury,100_000n);assert.equal(before.escrow-after.escrow,5_000_000n);
  const terminal=await readChain<Job>('get_job',{id});assert.equal(terminal.status,2);assert.equal(terminal.answer,expected);
  const digest=hash(Buffer.concat([Buffer.from('BlindSignal/proof/v1'),proof,...signals]));assert.equal(Buffer.from(terminal.proof_digest!).toString('hex'),digest);
  json(`docs/evidence/job-${id}-proof.json`,{deploymentId:deployment.deploymentId,jobId:id.toString(),...bundle,proofHex:proof.toString('hex'),signalsHex:signals.map((b:Buffer)=>b.toString('hex')),digest});
  await invariant();evidence(`${step}-settlement`,{jobId:id,expected,provingMs,before,after,digest});
  await reject(`${step}-replay`,provider,'settle_job',{id,proof,signals},9);
}
const startBalance=await balances();assert(startBalance.buyer>=50_000_000n,'Need at least 5 official testnet USDC for smoke funding');
writeFileSync(activePath,JSON.stringify({run,deploymentId:deployment.deploymentId,startedAtUtc:startedAt,lastCompleted:null},null,2)+'\n',{mode:0o600,flag:'wx'});
for(const [key,threshold,expected]of [['inventory',500n,true],['inventory',1000n,false],['revenue',1000000n,true],['revenue',2000000n,false]] as const){
  const q=await quote(key,threshold),step=`${key}-${expected?'yes':'no'}`;const before=await balances();
  const id=await invoke<bigint>(buyer,'create_direct_job',{buyer:buyer.publicKey(),quote:q},`${step}-fund`);const after=await balances();
  assert.equal(before.buyer-after.buyer,q.price);assert.equal(after.escrow-before.escrow,q.price);evidence(`${step}-fund`,{jobId:id,before,after});
  await proveAndSettle(id,key,expected,step);
}
const timeoutId=await invoke<bigint>(buyer,'create_direct_job',{buyer:buyer.publicKey(),quote:await quote('timeout',500n)},'timeout-fund');
await reject('early-refund',deployer,'refund_job',{id:timeoutId},11);
const timeoutJob=await readChain<Job>('get_job',{id:timeoutId});
while(await ledgerNow()<timeoutJob.terms.expires_at)await new Promise(r=>setTimeout(r,3000));
const refundBefore=await balances();await invoke(deployer,'refund_job',{id:timeoutId},'refund');const refundAfter=await balances();
assert.equal(refundAfter.buyer-refundBefore.buyer,5_000_000n);assert.equal(refundBefore.escrow-refundAfter.escrow,5_000_000n);evidence('full-direct-refund',{jobId:timeoutId,before:refundBefore,after:refundAfter});
const inv=await quote('inventory',500n),timeout=await quote('timeout',500n);
const vaultId=await invoke<bigint>(buyer,'create_vault',{owner:buyer.publicKey(),params:{agent:agent.publicKey(),allowed:[inv.service_id,timeout.service_id].sort((a,b)=>a<b?-1:1),per_job_max:5_000_000n,gross_cap:15_000_000n,expires_at:(await ledgerNow())+3600n,deposit:20_000_000n}},'vault');
await invariant();evidence('vault-deposit',{vaultId,vault:await readChain<Vault>('get_vault',{id:vaultId})});
await reject('agent-per-job-limit',agent,'create_agent_job',{id:vaultId,quote:{...await quote('inventory',500n),price:6_000_000n}},17);
await reject('agent-service-denied',agent,'create_agent_job',{id:vaultId,quote:await quote('revenue',1000000n)},16);
const agentJob=await invoke<bigint>(agent,'create_agent_job',{id:vaultId,quote:await quote('inventory',500n)},'agent-fund');await proveAndSettle(agentJob,'inventory',true,'agent');
const agentTimeout=await invoke<bigint>(agent,'create_agent_job',{id:vaultId,quote:await quote('timeout',500n)},'agent-timeout');
await invoke(buyer,'revoke_vault',{id:vaultId},'revoke');await reject('revoked-agent',agent,'create_agent_job',{id:vaultId,quote:await quote('inventory',500n)},14);
const aj=await readChain<Job>('get_job',{id:agentTimeout});while(await ledgerNow()<aj.terms.expires_at)await new Promise(r=>setTimeout(r,3000));
await invoke(deployer,'refund_job',{id:agentTimeout},'vault-refund');const vault=await readChain<Vault>('get_vault',{id:vaultId});assert.equal(vault.available,15_000_000n);assert.equal(vault.gross_reserved_ever,10_000_000n);assert.equal(vault.pending,0n);evidence('vault-refund-keeps-gross',{vault});
await invoke(buyer,'withdraw_vault',{id:vaultId,value:vault.available},'withdraw');await invariant();assert.equal((await readChain<Vault>('get_vault',{id:vaultId})).available,0n);evidence('owner-recovery-after-revoke');
json('docs/evidence/latest-smoke.json',{run,filename:`smoke-${run}.json`,deploymentId:deployment.deploymentId,status:'PASS'});
unlinkSync(activePath);
console.log('Real protocol Testnet smoke passed:',run);process.exit(0);
