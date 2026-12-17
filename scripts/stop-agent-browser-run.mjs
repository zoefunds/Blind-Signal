import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {identity,json} from './testnet-lib.mjs';

const runId=process.argv[2];
if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(runId??''))throw new Error('RUN_ID_REQUIRED');
const base='https://blind-signal-api.vercel.app',owner=identity('buyer');
const challengeResponse=await fetch(base+'/v1/auth/challenge',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({address:owner.publicKey()})});assert.equal(challengeResponse.status,200);
const challenge=await challengeResponse.json();
const digest=createHash('sha256').update(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(challenge.message)])).digest();
const signature=Buffer.from(owner.sign(digest)).toString('base64');
const login=await fetch(base+'/v1/auth/verify',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({nonce:challenge.nonce,address:owner.publicKey(),signature,client:'cli'})});assert.equal(login.status,200);
const {token}=await login.json();
const stopped=await fetch(`${base}/v1/agent-runs/${runId}/stop`,{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:'{}'});assert.equal(stopped.status,200);
const result=await stopped.json();assert.equal(result.id,runId);assert.equal(result.state,'STOPPED');assert.equal(result.stopRequested,true);
json(`docs/evidence/agent-run-stop-${runId}.json`,{network:'Stellar Testnet',runId,owner:owner.publicKey(),state:result.state,stopRequested:result.stopRequested,transactionSigning:false,passed:true});
console.log(JSON.stringify({runId,state:result.state,stopRequested:result.stopRequested,transactionSigning:false,passed:true}));
