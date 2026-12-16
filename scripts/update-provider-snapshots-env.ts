import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {openPrivate,identity} from './testnet-lib.mjs';
import {commitment} from '../packages/zk/encoding.mjs';

const cwd=process.env.BLINDSIGNAL_PROVIDER_VERCEL_CWD;
if(!cwd)throw new Error('PROVIDER_VERCEL_LINK_CWD_REQUIRED');
const plan=JSON.parse(readFileSync('private/snapshot-refresh-plan.json','utf8')) as {deploymentId:string;services:{id:string;key:string;targetVersion:string}[]};
const deployment=JSON.parse(readFileSync('deployments/testnet.json','utf8'));
if(plan.deploymentId!==deployment.deploymentId)throw new Error('REFRESH_PLAN_DEPLOYMENT_MISMATCH');
const fixtures=JSON.parse(readFileSync('fixtures/services.json','utf8')) as {id:string;key:string;provider:string}[];
const provider=identity('provider').publicKey();
const snapshots:Record<string,Record<string,unknown>>={};
for(const item of plan.services){
 if(item.key==='timeout')continue;
 const fixture=fixtures.find(f=>f.id===item.id&&f.key===item.key);if(!fixture||fixture.provider!==provider)throw new Error('PROVIDER_FIXTURE_MISMATCH');
 snapshots[item.key]={};
 for(let version=1;version<=Number(item.targetVersion);version++){
  const s=openPrivate(`private/${item.key}-snapshot-v${version}.enc.json`);
  if(s.snapshot_version!==String(version)||s.root!==await commitment(s))throw new Error(`PRIVATE_SNAPSHOT_MISMATCH:${item.key}:v${version}`);
  snapshots[item.key][String(version)]=s;
 }
}
const child=spawn('vercel',['env','add','BLINDSIGNAL_PROVIDER_SNAPSHOTS','production','--force','--yes','--cwd',cwd],{stdio:['pipe','ignore','ignore']});
child.stdin.end(JSON.stringify(snapshots));
const code=await new Promise<number>((resolve,reject)=>{child.on('error',reject);child.on('close',code=>resolve(code??1));});
if(code!==0)throw new Error(`PROVIDER_ENV_UPDATE_FAILED:${code}`);
console.log(JSON.stringify({stage:'PROVIDER_SNAPSHOT_ENV_UPDATED',serviceVersions:Object.fromEntries(plan.services.filter(s=>s.key!=='timeout').map(s=>[s.id,s.targetVersion])),privateValuesLogged:false}));
