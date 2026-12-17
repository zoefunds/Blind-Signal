"use client";
import {useEffect,useRef,useState} from 'react';
import {ShieldCheck,Upload} from 'lucide-react';
import {BlindSignalClient} from '../../../packages/sdk/src/index';
import manifest from '../../../deployments/testnet.json';
import {useWallet,TransactionAction} from './session';
import {Button,ErrorBox,Field,Panel,Pill} from './ui';

type Proof={proof:Uint8Array;signals:Uint8Array[];answer:boolean};
const fromHex=(value:string)=>{if(!/^[0-9a-f]+$/.test(value)||value.length%2)throw new Error('Invalid local proof encoding');return Uint8Array.from(value.match(/../g)??[],x=>parseInt(x,16));};
const toHex=(value:Uint8Array)=>Array.from(value,x=>x.toString(16).padStart(2,'0')).join('');
const messages:Record<string,string>={
 INVALID_LOCAL_BACKUP:'Choose the encrypted snapshot backup downloaded from this service.',
 BACKUP_DOMAIN_MISMATCH:'This backup belongs to another service or deployment.',
 BACKUP_DECRYPTION_FAILED:'The backup passphrase is incorrect, or the file is damaged.',
 INVALID_LOCAL_SNAPSHOT:'The decrypted snapshot has an invalid format.',
 SNAPSHOT_JOB_MISMATCH:'This backup does not match the funded job snapshot.',
 SNAPSHOT_COMMITMENT_MISMATCH:'The private values do not match the published commitment.',
 PROVING_ARTIFACT_UNAVAILABLE:'Pinned proving artifacts could not be downloaded. Check the connection and retry.',
 PROVING_ARTIFACT_HASH_MISMATCH:'A proving artifact failed its pinned checksum. Stop and contact support.',
 LOCAL_PROVING_FAILED:'Local proof generation failed. Check memory and the pinned artifacts, then retry.',
 LOCAL_PROOF_VERIFICATION_FAILED:'The locally generated proof did not verify. Nothing was submitted.',
};
export function ProviderLocalProof({id,onSettled}:{id:string;onSettled:()=>void}){
 const wallet=useWallet(),worker=useRef<Worker|null>(null),pendingReject=useRef<((reason?:unknown)=>void)|null>(null),cancelled=useRef(false);
 const [file,setFile]=useState<File|null>(null),[password,setPassword]=useState(''),[stage,setStage]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState<unknown>(null),[proof,setProof]=useState<Proof|null>(null);
 useEffect(()=>()=>{cancelled.current=true;worker.current?.terminate();worker.current=null;pendingReject.current?.(new Error('LOCAL_PROVING_CANCELLED'));pendingReject.current=null;},[]);
 async function generate(){
  if(!file||!password){setError(new Error('Choose your encrypted backup and enter its local passphrase.'));return;}
  cancelled.current=false;setBusy(true);setProof(null);setError(null);setStage('Checking the chain job');
  try{
   if(file.size>32768)throw new Error('Encrypted backup is too large.');
   const chain=new BlindSignalClient(manifest);await chain.verifyDeployment();
   const job=await chain.getJob(BigInt(id)),ledger=await chain.ledger();
   if(job.status!==1)throw new Error('This job is no longer funded. Refresh its chain state.');
   if(job.terms.provider!==wallet.address)throw new Error('Connect the registered provider wallet.');
   if(job.terms.expires_at<=ledger.timestamp)throw new Error('The chain deadline has passed. This job can only be refunded.');
   const backup=await file.text();
   if(cancelled.current)throw new Error('LOCAL_PROVING_CANCELLED');
   const result=await new Promise<Proof>((resolve,reject)=>{
    pendingReject.current=reject;
    const next=new Worker(new URL('../lib/prover.worker.ts',import.meta.url),{type:'module'});worker.current=next;
    next.onmessage=(event:MessageEvent<{type:string;stage?:string;code?:string;proofHex?:string;signalsHex?:string[];answer?:boolean}>)=>{
     const data=event.data;
     if(data.type==='STAGE'){setStage(data.stage??'Working locally');return;}
     next.terminate();worker.current=null;pendingReject.current=null;
     if(data.type==='ERROR'){reject(new Error(messages[data.code??'']??'Local proving failed. Nothing was submitted.'));return;}
     if(data.type!=='READY'||!data.proofHex||!data.signalsHex||data.signalsHex.length!==8){reject(new Error('Local prover returned an invalid result.'));return;}
     try{const encoded=fromHex(data.proofHex),signals=data.signalsHex.map(fromHex);if(encoded.length!==256||signals.some(s=>s.length!==32))throw new Error('Invalid local proof length');resolve({proof:encoded,signals,answer:data.answer===true});}catch(e){reject(e);}
    };
    next.onerror=()=>{next.terminate();worker.current=null;pendingReject.current=null;reject(new Error('Local proving worker could not run. Nothing was submitted.'));};
    next.postMessage({type:'PROVE',backup,password,job:{deploymentId:manifest.deploymentId,serviceId:String(job.terms.service_id),version:String(job.terms.snapshot.data.version),templateId:String(job.terms.template_id),scopeHex:toHex(job.terms.scope_tag),rootHex:toHex(job.terms.snapshot.data.root),contextHex:toHex(job.context),threshold:String(job.terms.threshold)}});
   });
   const fresh=await chain.getJob(BigInt(id));const now=await chain.ledger();
   if(cancelled.current)throw new Error('LOCAL_PROVING_CANCELLED');
   if(fresh.status!==1||fresh.terms.expires_at<=now.timestamp)throw new Error('The job expired or changed while proving. No transaction was submitted.');
   setProof(result);setPassword('');setFile(null);setStage('Proof verified locally · ready for wallet review');
  }catch(e){if(e instanceof Error&&e.message==='LOCAL_PROVING_CANCELLED')setStage('Local proving cancelled. Nothing was submitted.');else {setError(e);setStage('');}}finally{setBusy(false);}
 }
 return <Panel title="Prove and settle locally">
  <Pill tone="proof"><ShieldCheck size={13}/> PRIVATE SNAPSHOT STAYS ON THIS DEVICE</Pill>
  <p style={{margin:'15px 0'}}>Choose the encrypted backup for this job’s registered snapshot. Your browser checks the pinned artifacts, generates a Groth16 proof locally, and verifies it before requesting a Freighter signature. Only the public proof is sent to Stellar Testnet.</p>
  <Field label="Encrypted snapshot backup"><input type="file" accept="application/json,.json" disabled={busy} onChange={e=>setFile(e.target.files?.[0]??null)}/></Field>
  <Field label="Local backup passphrase"><input type="password" autoComplete="off" value={password} disabled={busy} onChange={e=>setPassword(e.target.value)}/></Field>
  {stage&&<p role="status" aria-live="polite" className="notice">{stage}</p>}
  {!!error&&<ErrorBox error={error}/>}
  <div className="form-actions">
   <Button busy={busy} disabled={!file||password.length<12} onClick={()=>void generate()}><Upload size={16}/> Generate and verify proof</Button>
   {busy&&<Button className="secondary" onClick={()=>{cancelled.current=true;worker.current?.terminate();worker.current=null;pendingReject.current?.(new Error('LOCAL_PROVING_CANCELLED'));pendingReject.current=null;}}>Cancel local proving</Button>}
  </div>
  {proof&&<div className="stack" style={{marginTop:18}}>
   <p className="notice">Locally verified answer: <strong>{proof.answer?'YES':'NO'}</strong>. Both answers earn the quoted payout only after on-chain verification. Recheck the public job and XLM fee in the wallet review.</p>
   <TransactionAction label="Settle with verified proof" method="settle_job" scope={`job:${id}`} args={()=>({id:BigInt(id),proof:proof.proof,signals:proof.signals})} description="The provider wallet signs this exact public proof. Stellar verifies it against the immutable job before transferring test USDC. No private values, salt or passphrase are submitted." onSuccess={onSettled}/>
  </div>}
 </Panel>;
}
