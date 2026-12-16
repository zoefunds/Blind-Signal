import {readFileSync,existsSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {identity,json,sealPrivate,openPrivate} from './testnet-lib.mjs';
import {deployment,readChain,writeChain,ledgerNow} from './protocol-lib.js';
import {commitment,randomField,fieldBytes} from '../packages/zk/encoding.mjs';
import type {Service,Counters,Provider,Snapshot} from '../packages/contracts/src/types.js';
const provider=identity('provider');
const digest=(s:string)=>createHash('sha256').update(s).digest();
mkdirSync('fixtures',{recursive:true});
let registered=false;
try{await readChain<Provider>('get_provider',{address:provider.publicKey()});registered=true;}catch(e){if(!String(e).includes('Error(Contract, #1)'))throw e;}
if(!registered)await writeChain(provider,'register_provider',{provider:provider.publicKey(),metadata_hash:digest('BlindSignal synthetic demo provider v1')},'seed-provider');
const specs=[
  {key:'inventory',template:1,title:'Sensor inventory · Synthetic demo',thresholds:[100n,500n,1000n,2000n],timeout:600n,scope:{version:1,template:1,unit:'units',sku:'BS-SENSOR-01',slots:Array.from({length:16},(_,i)=>`warehouse-${i}`)},values:[80,40,60,30,55,20,45,15,70,35,25,50,10,40,20,25].map(String)},
  {key:'revenue',template:2,title:'Revenue threshold · Synthetic demo',thresholds:[100000n,500000n,1000000n,2000000n],timeout:600n,scope:{version:1,template:2,unit:'USD cents',period:'2026-12-synthetic',slots:Array.from({length:16},(_,i)=>`record-${i}`)},values:Array.from({length:16},(_,i)=>String((i+1)*10000))},
  {key:'timeout',template:1,title:'Timeout refund · Explicit demo scenario',thresholds:[500n],timeout:30n,scope:{version:1,template:1,unit:'units',sku:'TIMEOUT-SYNTHETIC',slots:Array.from({length:16},(_,i)=>`warehouse-${i}`)},values:Array(16).fill('40')},
];
// Stable canonical JSON recursively sorts keys; descriptor is public and versioned.
function canonical(value:unknown):string{if(Array.isArray(value))return `[${value.map(canonical).join(',')}]`;if(value&&typeof value==='object')return `{${Object.entries(value).sort(([a],[b])=>a.localeCompare(b,'en')).map(([k,v])=>`${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;return JSON.stringify(value);}
const listings:object[]=[];
for(const spec of specs){
  const scopeJson=canonical(spec.scope);const scopeHash=digest(`BlindSignal/scope/v1\n${scopeJson}`);
  const metadata={title:spec.title,description:'Public synthetic fixture. Provider self-attested; proof confirms computation, not real-world inventory or revenue.',scope:spec.scope,scopeHash:scopeHash.toString('hex'),provenance:'PROVIDER_SELF_ATTESTED_SYNTHETIC'};
  const metadataJson=canonical(metadata),metadataHash=digest(metadataJson);
  const label=`seed-${spec.key}-service`;
  const sid=await writeChain<bigint>(provider,'create_service',{provider:provider.publicKey(),params:{template_id:spec.template,scope_hash:scopeHash,metadata_hash:metadataHash,thresholds:spec.thresholds,price:5_000_000n,max_age:86400n,timeout:spec.timeout}},label);
  const svc=await readChain<Service>('get_service',{id:sid});
  const path=`private/${spec.key}-snapshot.enc.json`;
  let snapshot;
  if(existsSync(path))snapshot=openPrivate(path);else{
    snapshot={values:spec.values,salt:randomField(),scope_tag:BigInt('0x'+Buffer.from(svc.scope_tag).toString('hex')).toString(),snapshot_version:'1',template_id:String(spec.template)};
    snapshot.root=await commitment(snapshot);sealPrivate(path,snapshot);
  }
  if(svc.latest===0n)await writeChain(provider,'publish_snapshot',{id:sid,params:{version:1n,root:fieldBytes(snapshot.root),observed_at:await ledgerNow(),provenance_hash:digest('PROVIDER_SELF_ATTESTED_SYNTHETIC')}},`seed-${spec.key}-snapshot`);
  listings.push({key:spec.key,id:sid.toString(),provider:provider.publicKey(),metadata,metadataCanonical:metadataJson,metadataHash:metadataHash.toString('hex'),scopeCanonical:scopeJson});
  console.log('Registered real service',spec.key,sid.toString());
}
json('fixtures/services.json',listings);deployment.publicDemoServiceIds=listings.map((x:any)=>x.id);deployment.demoTimeoutServiceId=(listings.find((x:any)=>x.key==='timeout') as any)?.id;deployment.readSource=identity('deployer').publicKey();json('deployments/testnet.json',deployment);
