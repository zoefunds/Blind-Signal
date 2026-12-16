import {readFileSync,existsSync,openSync,writeSync,fsyncSync,closeSync,renameSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {identity,openPrivate,sealPrivate} from './testnet-lib.mjs';
import {deployment,readChain,writeChain,ledgerNow} from './protocol-lib.js';
import {commitment,randomField,fieldBytes} from '../packages/zk/encoding.mjs';
import type {Service} from '../packages/contracts/src/types.ts';

const stageOnly=process.argv.includes('--stage-only'),publishOnly=process.argv.includes('--publish-only');
if(stageOnly===publishOnly)throw new Error('CHOOSE_ONE_REFRESH_PHASE');
const provider=identity('provider'),fixtures=JSON.parse(readFileSync('fixtures/services.json','utf8')) as {id:string;key:string}[];
const planPath='private/snapshot-refresh-plan.json';
type Plan={deploymentId:string;services:{id:string;key:string;targetVersion:string}[]};
function save(plan:Plan){const temp=`${planPath}.tmp`,fd=openSync(temp,'w',0o600);try{writeSync(fd,JSON.stringify(plan));fsyncSync(fd);}finally{closeSync(fd);}renameSync(temp,planPath);}
let plan:Plan;
if(existsSync(planPath))plan=JSON.parse(readFileSync(planPath,'utf8')) as Plan;
else{
 const entries=[];
 for(const item of fixtures){const service=await readChain<Service>('get_service',{id:BigInt(item.id)});if(service.provider!==provider.publicKey())throw new Error('PROVIDER_MISMATCH');entries.push({id:item.id,key:item.key,targetVersion:String(service.latest+1n)});}
 plan={deploymentId:deployment.deploymentId,services:entries};save(plan);
}
if(plan.deploymentId!==deployment.deploymentId||plan.services.length!==fixtures.length||plan.services.some((item,index)=>item.id!==fixtures[index].id||item.key!==fixtures[index].key))throw new Error('REFRESH_PLAN_DEPLOYMENT_MISMATCH');
for(const item of plan.services){
 const id=BigInt(item.id),version=BigInt(item.targetVersion),service=await readChain<Service>('get_service',{id});
 if(service.provider!==provider.publicKey()||service.latest<version-1n||service.latest>version)throw new Error(`REFRESH_PLAN_CHAIN_MISMATCH:${item.id}`);
 const path=`private/${item.key}-snapshot-v${version}.enc.json`;
 let next;
 if(existsSync(path))next=openPrivate(path);
 else{
  if(service.latest!==version-1n)throw new Error(`REFRESH_BACKUP_MISSING:${item.id}`);
  const oldVersion=version-1n,oldPath=`private/${item.key}-snapshot-v${oldVersion}.enc.json`,fallback=`private/${item.key}-snapshot.enc.json`;
  const old=openPrivate(existsSync(oldPath)?oldPath:fallback);
  if(old.snapshot_version!==String(oldVersion))throw new Error(`OLD_VERSION_BACKUP_MISSING:${item.id}`);
  if(!existsSync(oldPath))sealPrivate(oldPath,old);
  next={values:old.values,salt:randomField(),scope_tag:BigInt('0x'+Buffer.from(service.scope_tag).toString('hex')).toString(),snapshot_version:String(version),template_id:String(service.terms.template_id)};
  const root=await commitment(next);next={...next,root};sealPrivate(path,next);
 }
 if(next.snapshot_version!==String(version)||next.template_id!==String(service.terms.template_id)||next.scope_tag!==BigInt('0x'+Buffer.from(service.scope_tag).toString('hex')).toString()||next.root!==await commitment(next))throw new Error(`REFRESH_BACKUP_MISMATCH:${item.id}`);
 console.log(JSON.stringify({stage:'STAGED',serviceId:item.id,version:String(version)}));
 if(stageOnly)continue;
 if(service.latest===version){console.log(JSON.stringify({stage:'ALREADY_PUBLISHED',serviceId:item.id,version:String(version)}));continue;}
 const observed_at=await ledgerNow();
 await writeChain(provider,'publish_snapshot',{id,params:{version,root:fieldBytes(next.root),observed_at,provenance_hash:createHash('sha256').update('PROVIDER_SELF_ATTESTED_SYNTHETIC').digest()}},`refresh-${deployment.deploymentId.slice(0,12)}-${item.key}-v${version}`);
 const confirmed=await readChain<Service>('get_service',{id});if(confirmed.latest!==version)throw new Error(`SNAPSHOT_NOT_CONFIRMED:${item.id}`);
 console.log(JSON.stringify({stage:'PUBLISHED',serviceId:item.id,version:String(version)}));
}
if(!stageOnly){const archive=`private/snapshot-refresh-plan-${plan.services.map(s=>`${s.id}v${s.targetVersion}`).join('-')}.json`;renameSync(planPath,archive);}
