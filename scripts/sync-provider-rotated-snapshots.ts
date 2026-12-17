import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {commitment} from '../packages/zk/encoding.mjs';
import {identity,openPrivate,sealPrivate} from './testnet-lib.mjs';
import {snapshotForVersion,type PrivateSnapshot} from '../apps/provider/src/snapshot-rotation.ts';
import manifest from '../deployments/testnet.json' with {type:'json'};
import fixtures from '../fixtures/services.json' with {type:'json'};

const client=new BlindSignalClient(manifest);
await client.verifyDeployment();
const provider=identity('provider').publicKey();
const results=[];
for(const fixture of fixtures.filter(item=>item.key!=='timeout')){
 assert.equal(fixture.provider,provider);
 const id=BigInt(fixture.id),service=await client.getService(id);
 assert.equal(service.provider,provider);
 if(service.latest>100n)throw new Error('SNAPSHOT_SYNC_BOUND');
 const versions:Record<string,PrivateSnapshot>={};
 for(let version=1n;version<=service.latest;version++){
  const path=`private/${fixture.key}-snapshot-v${version}.enc.json`;
  const existed=existsSync(path);
  const snapshot=existed?openPrivate(path) as PrivateSnapshot:await snapshotForVersion(versions,version,manifest.deploymentId,id);
  if(snapshot.snapshot_version!==String(version)||snapshot.root!==await commitment(snapshot))throw new Error('LOCAL_SNAPSHOT_INVALID');
  const chain=await client.getSnapshot(id,version);
  const chainRoot=BigInt('0x'+Buffer.from(chain.data.root).toString('hex')).toString();
  if(snapshot.root!==chainRoot)throw new Error('LOCAL_SNAPSHOT_CHAIN_MISMATCH');
  if(!existed)sealPrivate(path,snapshot);
  versions[String(version)]=snapshot;
  if(!existed)results.push({serviceId:String(id),version:String(version),encryptedBackupCreated:true});
 }
}
console.log(JSON.stringify({network:'testnet',deploymentId:manifest.deploymentId,created:results,privateValuesLogged:false}));
