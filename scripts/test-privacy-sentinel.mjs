import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {chromium} from '@playwright/test';
import {openPrivate} from './testnet-lib.mjs';

const snapshots=['inventory','revenue','timeout'].map(name=>openPrivate(`private/${name}-snapshot-v2.enc.json`));
const sentinels=snapshots.flatMap(s=>[String(s.salt),BigInt(s.salt).toString(16).padStart(64,'0'),JSON.stringify(s.values)]);
const apiBase='https://blind-signal-api.vercel.app';
const paths=['/v1/config','/v1/services?limit=100','/v1/services/1','/v1/services/1/snapshots','/v1/jobs?limit=100','/v1/jobs/10','/v1/jobs/10/receipt','/v1/jobs/10/proof','/v1/explorer/events?limit=100','/v1/explorer/stats'];
const payloads=[];
for(const path of paths){const response=await fetch(apiBase+path,{signal:AbortSignal.timeout(30000)});assert.equal(response.status,200,path);payloads.push({source:path,text:await response.text()});}
const txHash='d504a56c4235d5bfe4754cd190d571b2546a031594f175a870063e2fa9f453ed';
const rpc=await fetch('https://soroban-testnet.stellar.org',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getTransaction',params:{hash:txHash}}),signal:AbortSignal.timeout(30000)});
assert.equal(rpc.status,200);payloads.push({source:'Stellar RPC settled job 10 transaction',text:await rpc.text()});
const browser=await chromium.launch({headless:true});
try{
  const page=await browser.newPage();const responses=[];
  page.on('response',r=>{if(r.url().includes('/api/'))responses.push(r.text().then(text=>payloads.push({source:'browser API response',text})).catch(()=>{}));});
  const navigation=await page.goto('https://blind-signal.vercel.app/receipts/10',{waitUntil:'networkidle',timeout:90000});
  assert.equal(navigation.status(),200);await Promise.all(responses);
  payloads.push({source:'browser receipt DOM',text:await page.content()});
}finally{await browser.close();}
const tracked=execFileSync('git',['ls-files','-z']).toString().split('\0').filter(Boolean);
let publicPayloadMatches=0,trackedFileMatches=0,privateFieldKeys=0;const privateFieldKeySources=[];
const containsPrivateField=(value,path=[])=>{
  if(!value||typeof value!=='object')return false;
  return Object.entries(value).some(([key,child])=>key==='salt'||key==='values'&&path.at(-1)!=='funding'||containsPrivateField(child,[...path,key]));
};
for(const {source,text} of payloads){for(const sentinel of sentinels)if(text.includes(sentinel))publicPayloadMatches++;
  if(source.startsWith('/v1/')&&containsPrivateField(JSON.parse(text))){privateFieldKeys++;privateFieldKeySources.push(source);}
}
for(const path of tracked){const bytes=readFileSync(path);for(const sentinel of sentinels)if(bytes.includes(Buffer.from(sentinel)))trackedFileMatches++;}
if(publicPayloadMatches||trackedFileMatches||privateFieldKeys)console.error(JSON.stringify({publicPayloadMatches,trackedFileMatches,privateFieldKeySources}));
assert.equal(publicPayloadMatches,0);assert.equal(trackedFileMatches,0);assert.equal(privateFieldKeys,0);
console.log(JSON.stringify({network:'Stellar Testnet',privateSnapshotsChecked:snapshots.length,highEntropyAndWholeWitnessSentinels:sentinels.length,publicPayloadsChecked:payloads.length,trackedFilesChecked:tracked.length,publicPayloadMatches,trackedFileMatches,privateFieldKeys,passed:true},null,2));
