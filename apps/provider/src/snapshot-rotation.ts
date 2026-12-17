import {createHmac} from 'node:crypto';
import {FIELD,commitment,fieldBytes} from '../../../packages/zk/encoding.mjs';

export type PrivateSnapshot={values:string[];salt:string;scope_tag:string;snapshot_version:string;template_id:string;root:string;rotation_base_version?:string};

// Keep provider bookkeeping out of Circom's strict input namespace.
export function thresholdWitness(snapshot:PrivateSnapshot,threshold:string,jobContext:string){
 return {values:snapshot.values,salt:snapshot.salt,scope_tag:snapshot.scope_tag,snapshot_version:snapshot.snapshot_version,template_id:snapshot.template_id,root:snapshot.root,threshold,job_context:jobContext};
}

// The base salt is local to the synthetic provider. Derivation lets a restarted
// daemon reconstruct a later commitment without writing private slots to the
// public API database or relying on ephemeral container storage.
export async function rotatedSnapshot(base:PrivateSnapshot,version:bigint,deploymentId:string,serviceId:bigint):Promise<PrivateSnapshot>{
 if(version<=BigInt(base.snapshot_version)||version>=2n**64n)throw new Error('ROTATION_VERSION_INVALID');
 if(base.rotation_base_version)throw new Error('ROTATION_LINEAGE_INVALID');
 if(BigInt(base.salt)<=0n||base.root!==await commitment(base))throw new Error('ROTATION_BASE_MISMATCH');
 const key=fieldBytes(base.salt);
 let salt:string|undefined;
 for(let nonce=0;nonce<256;nonce++){
  const input=`BlindSignal synthetic snapshot rotation v1\0${deploymentId}\0${serviceId}\0${version}\0${nonce}`;
  const candidate=BigInt('0x'+createHmac('sha256',key).update(input).digest('hex'));
  if(candidate>0n&&candidate<FIELD){salt=candidate.toString();break;}
 }
 if(!salt)throw new Error('ROTATION_SALT_DERIVATION_FAILED');
 const next:PrivateSnapshot={values:[...base.values],salt,scope_tag:base.scope_tag,snapshot_version:String(version),template_id:base.template_id,root:'',rotation_base_version:base.snapshot_version};
 next.root=await commitment(next);
 return next;
}

export async function snapshotForVersion(versions:Record<string,PrivateSnapshot>,version:bigint,deploymentId:string,serviceId:bigint):Promise<PrivateSnapshot>{
 const explicit=versions[String(version)];
 if(explicit){if(explicit.snapshot_version!==String(version)||explicit.root!==await commitment(explicit))throw new Error('EXPLICIT_SNAPSHOT_MISMATCH');return explicit;}
 const bases=Object.entries(versions).filter(([v])=>/^\d+$/.test(v)&&BigInt(v)<version).sort(([a],[b])=>BigInt(a)>BigInt(b)?-1:1);
 if(!bases.length)throw new Error('ROTATION_BASE_UNAVAILABLE');
 const latest=bases[0][1];
 const baseVersion=latest.rotation_base_version??latest.snapshot_version;
 const base=versions[baseVersion];
 if(!base||base.snapshot_version!==baseVersion||base.rotation_base_version)throw new Error('ROTATION_LINEAGE_INVALID');
 return rotatedSnapshot(base,version,deploymentId,serviceId);
}
