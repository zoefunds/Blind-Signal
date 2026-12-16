import assert from 'node:assert/strict';
import {existsSync,readFileSync,readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {chromium} from '@playwright/test';
import postgres from 'postgres';
import {openPrivate,json} from './testnet-lib.mjs';

const snapshots=readdirSync('private').filter(name=>name.includes('snapshot')&&name.endsWith('.enc.json'))
  .map(name=>openPrivate(`private/${name}`)).filter(value=>value&&typeof value.salt==='string'&&Array.isArray(value.values));
assert(snapshots.length>=3);
const sentinels=snapshots.flatMap(s=>[String(s.salt),BigInt(s.salt).toString(16).padStart(64,'0'),JSON.stringify(s.values)]);
const apiBase='https://blind-signal-api.vercel.app';
const paths=['/v1/config','/v1/services?limit=100','/v1/services/1','/v1/services/1/snapshots','/v1/jobs?limit=100','/v1/jobs/10','/v1/jobs/10/receipt','/v1/jobs/10/proof','/v1/jobs/34','/v1/jobs/34/receipt','/v1/jobs/34/proof','/v1/explorer/events?limit=100','/v1/explorer/stats'];
const payloads=[];
for(const path of paths){const response=await fetch(apiBase+path,{signal:AbortSignal.timeout(30000)});assert.equal(response.status,200,path);payloads.push({source:path,text:await response.text()});}
const txHash='d504a56c4235d5bfe4754cd190d571b2546a031594f175a870063e2fa9f453ed';
const rpc=await fetch('https://soroban-testnet.stellar.org',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getTransaction',params:{hash:txHash}}),signal:AbortSignal.timeout(30000)});
assert.equal(rpc.status,200);payloads.push({source:'Stellar RPC settled job 10 transaction',text:await rpc.text()});
const browser=await chromium.launch({headless:true});
try{
  const page=await browser.newPage();const responses=[];
  page.on('response',r=>{if(r.url().includes('/api/'))responses.push(r.text().then(text=>payloads.push({source:'browser API response',text})).catch(()=>{}));});
  const navigation=await page.goto('https://blind-signal.vercel.app/receipts/34',{waitUntil:'networkidle',timeout:90000});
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
const url=process.env.DATABASE_URL;
if(!url||new URL(url).pathname!=='/neondb')throw new Error('HOSTED_DATABASE_URL_REQUIRED');
const sql=postgres(url,{max:1,idle_timeout:5,connect_timeout:10,prepare:false});
let databaseRowsChecked=0,databaseMatches=0,databasePrivateFieldKeys=0;
try{
  const tables=await sql`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name`;
  for(const {table_name} of tables){
    assert.match(table_name,/^[a-z_]+$/);
    const rows=await sql.unsafe(`SELECT row_to_json(t)::text AS body FROM public.${table_name} AS t`);
    for(const row of rows){
      databaseRowsChecked++;
      for(const sentinel of sentinels)if(row.body.includes(sentinel))databaseMatches++;
      if(containsPrivateField(JSON.parse(row.body)))databasePrivateFieldKeys++;
    }
  }
}finally{await sql.end();}
const logPath='/tmp/blindsignal-provider-log-audit.jsonl';
const logText=existsSync(logPath)?readFileSync(logPath,'utf8'):'';
const hostedLogRows=logText.split('\n').filter(Boolean).length;
let hostedLogMatches=0;
for(const sentinel of sentinels)if(logText.includes(sentinel))hostedLogMatches++;
const apiLogPath='/tmp/blindsignal-api-log-audit.jsonl';
const apiLogText=existsSync(apiLogPath)?readFileSync(apiLogPath,'utf8'):'';
const apiLogRows=apiLogText.split('\n').filter(Boolean).length;
let apiLogMatches=0;
for(const sentinel of sentinels)if(apiLogText.includes(sentinel))apiLogMatches++;
if(publicPayloadMatches||trackedFileMatches||privateFieldKeys)console.error(JSON.stringify({publicPayloadMatches,trackedFileMatches,privateFieldKeySources}));
assert.equal(publicPayloadMatches,0);assert.equal(trackedFileMatches,0);assert.equal(privateFieldKeys,0);
assert.equal(databaseMatches,0);assert.equal(databasePrivateFieldKeys,0);assert.equal(hostedLogMatches,0);
assert.equal(apiLogMatches,0);
const result={date:new Date().toISOString(),network:'Stellar Testnet',receiptJobsChecked:['10','34'],privateSnapshotsChecked:snapshots.length,highEntropyAndWholeWitnessSentinels:sentinels.length,publicPayloadsChecked:payloads.length,trackedFilesChecked:tracked.length,databaseRowsChecked,hostedLogRows,apiLogRows,publicPayloadMatches,trackedFileMatches,privateFieldKeys,databaseMatches,databasePrivateFieldKeys,hostedLogMatches,apiLogMatches,hostedLogsAvailable:hostedLogRows>0,partialPass:hostedLogRows===0};
json('docs/evidence/privacy-sentinel.json',result);
console.log(JSON.stringify(result,null,2));
