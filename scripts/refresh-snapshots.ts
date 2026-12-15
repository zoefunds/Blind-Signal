import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {identity,openPrivate,sealPrivate} from './testnet-lib.mjs';
import {deployment,readChain,writeChain,ledgerNow} from './protocol-lib.js';
import {commitment,randomField,fieldBytes} from '../packages/zk/encoding.mjs';
import type {Service} from '../packages/contracts/src/types.ts';
const provider=identity('provider');
const services=JSON.parse(readFileSync('fixtures/services.json','utf8')) as {id:string;key:string}[];
for(const item of services){
 const id=BigInt(item.id),service=await readChain<Service>('get_service',{id});if(service.provider!==provider.publicKey())throw new Error('PROVIDER_MISMATCH');
 const oldVersion=service.latest.toString(),version=service.latest+1n;
 const oldPath=`private/${item.key}-snapshot-v${oldVersion}.enc.json`;
 const fallback=`private/${item.key}-snapshot.enc.json`;
 const old=openPrivate(existsSync(oldPath)?oldPath:fallback);
 if(old.snapshot_version!==oldVersion)throw new Error('OLD_VERSION_BACKUP_MISSING');
 if(!existsSync(oldPath))sealPrivate(oldPath,old);
 const next={values:old.values,salt:randomField(),scope_tag:BigInt('0x'+Buffer.from(service.scope_tag).toString('hex')).toString(),snapshot_version:version.toString(),template_id:String(service.terms.template_id)};
 const root=await commitment(next);const path=`private/${item.key}-snapshot-v${version}.enc.json`;
 if(existsSync(path))throw new Error('NEW_VERSION_BACKUP_ALREADY_EXISTS');
 sealPrivate(path,{...next,root});
 const observed_at=await ledgerNow();
 await writeChain(provider,'publish_snapshot',{id,params:{version,root:fieldBytes(root),observed_at,provenance_hash:createHash('sha256').update('PROVIDER_SELF_ATTESTED_SYNTHETIC').digest()}},`refresh-${deployment.deploymentId.slice(0,12)}-${item.key}-v${version}`);
 const confirmed=await readChain<Service>('get_service',{id});if(confirmed.latest!==version)throw new Error('SNAPSHOT_NOT_CONFIRMED');
 console.log(JSON.stringify({serviceId:item.id,key:item.key,version:String(version),registered:true}));
}
