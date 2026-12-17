import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {commitment} from '../packages/zk/encoding.mjs';
import {identity,openPrivate} from './testnet-lib.mjs';
import type {PrivateSnapshot} from '../apps/provider/src/snapshot-rotation.ts';
import manifest from '../deployments/testnet.json' with {type:'json'};
import fixtures from '../fixtures/services.json' with {type:'json'};

const cwd=process.env.BLINDSIGNAL_PROVIDER_VERCEL_CWD;
if(!cwd)throw new Error('PROVIDER_VERCEL_LINK_CWD_REQUIRED');
const provider=identity('provider').publicKey();
const client=new BlindSignalClient(manifest);
await client.verifyDeployment();
const snapshots:Record<string,Record<string,PrivateSnapshot>>={};
const serviceVersions:Record<string,string>={};
for(const fixture of fixtures){
 assert.equal(fixture.provider,provider,'PROVIDER_FIXTURE_MISMATCH');
 const id=BigInt(fixture.id),service=await client.getService(id);
 assert.equal(service.provider,provider,'PROVIDER_CHAIN_MISMATCH');
 if(service.latest<1n||service.latest>100n)throw new Error('PROVIDER_SNAPSHOT_VERSION_BOUND');
 const versions:Record<string,PrivateSnapshot>={};
 for(let version=1n;version<=service.latest;version++){
  const snapshot=openPrivate(`private/${fixture.key}-snapshot-v${version}.enc.json`) as PrivateSnapshot;
  if(snapshot.snapshot_version!==String(version)||snapshot.root!==await commitment(snapshot))throw new Error('PRIVATE_SNAPSHOT_MISMATCH');
  const published=await client.getSnapshot(id,version);
  const chainRoot=BigInt('0x'+Buffer.from(published.data.root).toString('hex')).toString();
  if(snapshot.root!==chainRoot)throw new Error('PRIVATE_SNAPSHOT_CHAIN_MISMATCH');
  versions[String(version)]=snapshot;
 }
 const current=versions[String(service.latest)];
 if(current.template_id!==String(service.terms.template_id)||current.scope_tag!==BigInt('0x'+Buffer.from(service.scope_tag).toString('hex')).toString())throw new Error('PRIVATE_SNAPSHOT_TERMS_MISMATCH');
 snapshots[fixture.key]=versions;
 serviceVersions[fixture.id]=String(service.latest);
}
const child=spawn('vercel',['env','add','BLINDSIGNAL_PROVIDER_SNAPSHOTS','production','--force','--yes','--cwd',cwd],{stdio:['pipe','ignore','ignore']});
child.stdin.end(JSON.stringify(snapshots));
const code=await new Promise<number>((resolve,reject)=>{child.on('error',reject);child.on('close',code=>resolve(code??1));});
if(code!==0)throw new Error(`PROVIDER_ENV_UPDATE_FAILED:${code}`);
console.log(JSON.stringify({stage:'PROVIDER_SNAPSHOT_ENV_UPDATED',serviceVersions,privateValuesLogged:false}));
