/// <reference lib="webworker" />
import {buildPoseidon} from 'circomlibjs';
import {groth16} from 'snarkjs';
import artifacts from '../../../circuits/artifacts.manifest.json';

const FIELD=21888242871839275222246405745257275088548364400416034343698204186575808495617n;
const BASE=21888242871839275222246405745257275088696311157297823662689037894645226208583n;
type PublicJob={deploymentId:string;serviceId:string;version:string;templateId:string;scopeHex:string;rootHex:string;contextHex:string;threshold:string};
type Message={type:'PROVE';backup:string;password:string;job:PublicJob};
const report=(stage:string)=>self.postMessage({type:'STAGE',stage});
const fail=(code:string):never=>{throw new Error(code);};
const hexBytes=(value:string,maxBytes:number)=>{
 if(value.length%2!==0||value.length>maxBytes*2||!/^[0-9a-f]+$/.test(value))fail('INVALID_LOCAL_BACKUP');
 return Uint8Array.from(value.match(/../g)??[],x=>parseInt(x,16));
};
const bytesHex=(value:Uint8Array)=>Array.from(value,x=>x.toString(16).padStart(2,'0')).join('');
const field=(value:string)=>{if(!/^(0|[1-9][0-9]*)$/.test(value)||BigInt(value)>=FIELD)fail('NONCANONICAL_LOCAL_FIELD');return BigInt(value);};
const coordinate=(value:string)=>{if(!/^(0|[1-9][0-9]*)$/.test(value)||BigInt(value)>=BASE)fail('INVALID_PROOF_COORDINATE');return BigInt(value).toString(16).padStart(64,'0');};
const signalBytes=(value:string)=>field(value).toString(16).padStart(64,'0');
const encodeProof=(proof:{pi_a:string[];pi_b:string[][];pi_c:string[]})=>[
 coordinate(proof.pi_a[0]),coordinate(proof.pi_a[1]),
 coordinate(proof.pi_b[0][1]),coordinate(proof.pi_b[0][0]),coordinate(proof.pi_b[1][1]),coordinate(proof.pi_b[1][0]),
 coordinate(proof.pi_c[0]),coordinate(proof.pi_c[1]),
].join('');
async function pinned(path:string,digest:string){
 const response=await fetch(`/prover/v1/${path}`,{cache:'force-cache'});
 if(!response.ok)fail('PROVING_ARTIFACT_UNAVAILABLE');
 const bytes=new Uint8Array(await response.arrayBuffer());
 const actual=bytesHex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
 if(actual!==digest)fail('PROVING_ARTIFACT_HASH_MISMATCH');
 return bytes;
}
async function prove({backup:raw,password,job}:Message){
 report('Checking encrypted local backup');
 if(raw.length>65536||password.length<12)fail('INVALID_LOCAL_BACKUP');
 const backup=JSON.parse(raw);
 if(backup.schema!==1||backup.deploymentId!==job.deploymentId||backup.serviceId!==job.serviceId||backup.kdf!=='PBKDF2-SHA256'||backup.iterations!==600000)fail('BACKUP_DOMAIN_MISMATCH');
 const salt=hexBytes(backup.salt,16),iv=hexBytes(backup.iv,12),ciphertext=hexBytes(backup.ciphertext,16384);
 if(salt.length!==16||iv.length!==12||ciphertext.length<17)fail('INVALID_LOCAL_BACKUP');
 const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
 const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['decrypt']);
 let snapshot:{values:string[];salt:string;scope_tag:string;snapshot_version:string;template_id:string;root:string};
 try{snapshot=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv},key,ciphertext)));}catch{throw new Error('BACKUP_DECRYPTION_FAILED');}
 if(!Array.isArray(snapshot.values)||snapshot.values.length!==16)fail('INVALID_LOCAL_SNAPSHOT');
 const values=snapshot.values.map(v=>{const n=field(v);if(n>=2n**32n)fail('INVALID_LOCAL_SNAPSHOT');return n;});
 const privateSalt=field(snapshot.salt);if(!privateSalt)fail('INVALID_LOCAL_SNAPSHOT');
 const scope=field(snapshot.scope_tag),version=field(snapshot.snapshot_version),template=field(snapshot.template_id),root=field(snapshot.root);
 if(version!==BigInt(job.version)||template!==BigInt(job.templateId)||scope!==BigInt(`0x${job.scopeHex}`)||root!==BigInt(`0x${job.rootHex}`))fail('SNAPSHOT_JOB_MISMATCH');
 const poseidon=await buildPoseidon(),hash=(xs:bigint[])=>poseidon.F.toObject(poseidon(xs));
 let computed=hash([1n,scope,template,version,privateSalt]);for(let i=0;i<16;i++)computed=hash([2n,computed,BigInt(i),values[i]]);
 if(computed!==root)fail('SNAPSHOT_COMMITMENT_MISMATCH');
 report('Checking pinned proving artifacts');
 const [, ,vkBytes]=await Promise.all([
  pinned('threshold_sum_v1.wasm',artifacts.files['threshold_sum_v1_js/threshold_sum_v1.wasm']),
  pinned('threshold.zkey',artifacts.files['threshold.zkey']),
  pinned('verification_key.json',artifacts.files['verification_key.json']),
 ]);
 report('Generating proof locally');
 const bundle=await groth16.fullProve({values:snapshot.values,salt:snapshot.salt,scope_tag:snapshot.scope_tag,snapshot_version:snapshot.snapshot_version,template_id:snapshot.template_id,root:snapshot.root,threshold:job.threshold,job_context:BigInt(`0x${job.contextHex}`).toString()},'/prover/v1/threshold_sum_v1.wasm','/prover/v1/threshold.zkey');
  if(bundle.publicSignals.length!==8)fail('PUBLIC_SIGNAL_COUNT_MISMATCH');
  const expected=[root,scope,version,template,BigInt(job.threshold),BigInt(`0x${job.contextHex}`)];
  if(bundle.publicSignals[0]!=='0'&&bundle.publicSignals[0]!=='1')fail('PROOF_ANSWER_INVALID');
  for(let i=0;i<expected.length;i++)if(field(bundle.publicSignals[i+2])!==expected[i])fail('PUBLIC_SIGNAL_JOB_MISMATCH');
  report('Verifying proof locally');
  if(!await groth16.verify(JSON.parse(new TextDecoder().decode(vkBytes)),bundle.publicSignals,bundle.proof))fail('LOCAL_PROOF_VERIFICATION_FAILED');
  self.postMessage({type:'READY',proofHex:encodeProof(bundle.proof),signalsHex:bundle.publicSignals.map(signalBytes),answer:bundle.publicSignals[0]==='1'});
}
self.onmessage=(event:MessageEvent<Message>)=>{if(event.data?.type!=='PROVE')return;void prove(event.data).catch(error=>{const code=error instanceof Error&&/^[A-Z_]+$/.test(error.message)?error.message:'LOCAL_PROVING_FAILED';self.postMessage({type:'ERROR',code});});};
