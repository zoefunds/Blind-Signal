import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import type {Deployment} from '../../../packages/config/src/index.ts';

type Snapshot={values:string[];salt:string;scope_tag:string;snapshot_version:string;template_id:string;root:string};
const hex=(value:unknown,maxBytes:number)=>{
 if(typeof value!=='string'||value.length%2!==0||value.length>maxBytes*2||!/^[0-9a-f]+$/.test(value))throw new Error('INVALID_BROWSER_BACKUP');
 return Buffer.from(value,'hex');
};
export async function openBrowserBackup(path:string,password:string,deployment:Deployment,serviceId:bigint):Promise<Snapshot>{
 if(!password||password.length<12)throw new Error('BACKUP_PASSPHRASE_REQUIRED');
 const raw=readFileSync(path);if(raw.length>32768)throw new Error('BROWSER_BACKUP_TOO_LARGE');
 const backup=JSON.parse(raw.toString('utf8'));
 if(backup.schema!==1||backup.deploymentId!==deployment.deploymentId||backup.serviceId!==String(serviceId)||backup.kdf!=='PBKDF2-SHA256'||backup.iterations!==600000)throw new Error('BROWSER_BACKUP_DOMAIN_MISMATCH');
 const salt=hex(backup.salt,16),iv=hex(backup.iv,12),ciphertext=hex(backup.ciphertext,16384);
 if(salt.length!==16||iv.length!==12||ciphertext.length<17)throw new Error('INVALID_BROWSER_BACKUP');
 const material=await webcrypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
 const key=await webcrypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['decrypt']);
 const plaintext=await webcrypto.subtle.decrypt({name:'AES-GCM',iv},key,ciphertext);
 const snapshot=JSON.parse(new TextDecoder().decode(plaintext)) as Snapshot;
 if(!Array.isArray(snapshot.values)||snapshot.values.length!==16||snapshot.values.some(v=>typeof v!=='string')||typeof snapshot.salt!=='string'||typeof snapshot.scope_tag!=='string'||typeof snapshot.snapshot_version!=='string'||typeof snapshot.template_id!=='string'||typeof snapshot.root!=='string')throw new Error('INVALID_BROWSER_SNAPSHOT');
 return snapshot;
}
