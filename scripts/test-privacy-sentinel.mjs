import assert from 'node:assert/strict';
import {existsSync,readFileSync,readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {chromium} from '@playwright/test';
import postgres from 'postgres';
import {openPrivate,json,identity} from './testnet-lib.mjs';

const snapshots=readdirSync('private').filter(name=>name.includes('snapshot')&&name.endsWith('.enc.json'))
  .map(name=>openPrivate(`private/${name}`)).filter(value=>value&&typeof value.salt==='string'&&Array.isArray(value.values));
assert(snapshots.length>=3);
const sentinels=snapshots.flatMap(s=>[String(s.salt),BigInt(s.salt).toString(16).padStart(64,'0'),JSON.stringify(s.values)]);
const privateKeySentinels=['buyer','provider','provider-browser','treasury','deployer','agent'].map(name=>identity(name).secret());
const privateTotals=snapshots.map(s=>s.values.reduce((sum,value)=>sum+BigInt(value),0n).toString()).filter(value=>value.length>=5);
sentinels.push(...privateKeySentinels);
const apiBase='https://blind-signal-api.vercel.app';
const indexResponse=await fetch(`${apiBase}/v1/jobs?limit=100`,{signal:AbortSignal.timeout(30000)});
assert.equal(indexResponse.status,200);
const indexText=await indexResponse.text();
const listedJobs=JSON.parse(indexText).data;
assert(Array.isArray(listedJobs));
const baselineRecentJobIds=['48','49','50','51','52','53','54'];
const newerSettledIds=listedJobs.filter(job=>Number(job.status)===2&&BigInt(job.terms.id)>54n).map(job=>job.terms.id);
const recentJobIds=[...new Set([...baselineRecentJobIds,...newerSettledIds])].sort((a,b)=>Number(a)-Number(b));
const paths=['/v1/config','/v1/services?limit=100','/v1/services/1','/v1/services/1/snapshots','/v1/services/2','/v1/services/2/snapshots','/v1/services/3','/v1/services/3/snapshots','/v1/jobs/10','/v1/jobs/10/receipt','/v1/jobs/10/proof','/v1/jobs/34','/v1/jobs/34/receipt','/v1/jobs/34/proof','/v1/jobs/39','/v1/jobs/39/receipt','/v1/jobs/39/proof','/v1/jobs/42','/v1/jobs/42/receipt','/v1/jobs/42/proof','/v1/jobs/43','/v1/jobs/43/receipt','/v1/jobs/43/proof','/v1/jobs/44','/v1/jobs/44/receipt','/v1/jobs/45','/v1/jobs/45/receipt','/v1/jobs/46','/v1/jobs/46/receipt','/v1/jobs/46/proof','/v1/jobs/47','/v1/jobs/47/receipt','/v1/jobs/47/proof','/v1/jobs/55','/v1/jobs/55/receipt','/v1/explorer/events?limit=100','/v1/explorer/stats'];
for(const id of recentJobIds)paths.push(`/v1/jobs/${id}`,`/v1/jobs/${id}/receipt`,`/v1/jobs/${id}/proof`);
const payloads=[{source:'/v1/jobs?limit=100',text:indexText}];
for(const path of paths){const response=await fetch(apiBase+path,{signal:AbortSignal.timeout(30000)});assert.equal(response.status,200,path);payloads.push({source:path,text:await response.text()});}
const historicalTransactions=[['10','d504a56c4235d5bfe4754cd190d571b2546a031594f175a870063e2fa9f453ed'],['39','ce167f261cad281219985e211023735a61ea6905e84646ff8194e9cb62b306ea'],['42','70ec1f9f7fe679dcdab6db54fca989b1ebc505659e0cf4e324eed18b3e9f18ae'],['43','6f81c35c35d2612d348e2e26479a1782d6f027eb5918c2507599c759eac160ea'],['44','069f6e022b885e758b5065e175e33adaf960c042e25520ba8bfc9172ca49cc49'],['45','76acc6ec1e9a4093290ba6473e6234682f9da092f5f16761ee02f086ac542c44'],['46','fefeff89bb24cbaa53f0fd23aa1ce097b0f9314413fdef4f000d51d672c19204'],['47','51bb7932b26a01eed46d525dceb56e98c68c26274b812d180f00acf458b11868']];
const recentTransactions=recentJobIds.map(id=>{
  const receipt=JSON.parse(payloads.find(payload=>payload.source===`/v1/jobs/${id}/receipt`).text);
  const settled=receipt.data?.transactions?.find(tx=>tx.data?.data?.kind==='settled');
  assert.match(settled?.tx_hash??'',/^[a-f0-9]{64}$/,`job ${id} settlement hash`);
  return [id,settled.tx_hash];
});
for(const [jobId,txHash] of [...historicalTransactions,...recentTransactions]){
  const rpc=await fetch('https://soroban-testnet.stellar.org',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getTransaction',params:{hash:txHash}}),signal:AbortSignal.timeout(30000)});
  assert.equal(rpc.status,200);payloads.push({source:`Stellar RPC settled job ${jobId} transaction`,text:await rpc.text()});
}
const browser=await chromium.launch({headless:true});
try{
  const page=await browser.newPage();const responses=[];
  page.on('response',r=>{if(r.url().includes('/api/'))responses.push(r.text().then(text=>payloads.push({source:'browser API response',text})).catch(()=>{}));});
  const navigation=await page.goto(`https://blind-signal.vercel.app/receipts/${recentJobIds.at(-1)}`,{waitUntil:'networkidle',timeout:90000});
  assert.equal(navigation.status(),200);await Promise.all(responses);
  payloads.push({source:'browser receipt DOM',text:await page.content()});
}finally{await browser.close();}
const tracked=execFileSync('git',['ls-files','-z']).toString().split('\0').filter(Boolean);
let publicPayloadMatches=0,trackedFileMatches=0,privateFieldKeys=0;const privateFieldKeySources=[];
let privateTotalMatches=0;
const containsPrivateField=(value,path=[])=>{
  if(!value||typeof value!=='object')return false;
  return Object.entries(value).some(([key,child])=>key==='salt'||key==='values'&&path.at(-1)!=='funding'||containsPrivateField(child,[...path,key]));
};
for(const {source,text} of payloads){for(const sentinel of sentinels)if(text.includes(sentinel))publicPayloadMatches++;
  for(const total of privateTotals)if(new RegExp(`(?<![0-9])${total}(?![0-9])`).test(text))privateTotalMatches++;
  if(source.startsWith('/v1/')&&containsPrivateField(JSON.parse(text))){privateFieldKeys++;privateFieldKeySources.push(source);}
}
for(const path of tracked){const bytes=readFileSync(path);for(const sentinel of sentinels)if(bytes.includes(Buffer.from(sentinel)))trackedFileMatches++;}
const url=process.env.DATABASE_URL;
if(!url||new URL(url).pathname!=='/neondb')throw new Error('HOSTED_DATABASE_URL_REQUIRED');
const sql=postgres(url,{max:1,idle_timeout:5,connect_timeout:10,prepare:false});
let databaseRowsChecked=0,databaseMatches=0,databasePrivateFieldKeys=0,databasePrivateTotalMatches=0;
try{
  const tables=await sql`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name`;
  for(const {table_name} of tables){
    assert.match(table_name,/^[a-z_]+$/);
    const rows=await sql.unsafe(`SELECT row_to_json(t)::text AS body FROM public.${table_name} AS t`);
    for(const row of rows){
      databaseRowsChecked++;
      for(const sentinel of sentinels)if(row.body.includes(sentinel))databaseMatches++;
      for(const total of privateTotals)if(new RegExp(`(?<![0-9])${total}(?![0-9])`).test(row.body))databasePrivateTotalMatches++;
      if(containsPrivateField(JSON.parse(row.body)))databasePrivateFieldKeys++;
    }
  }
}finally{await sql.end();}
const logPath='/tmp/blindsignal-provider-log-audit.jsonl';
const logText=existsSync(logPath)?readFileSync(logPath,'utf8'):'';
const logRows=logText.split('\n').filter(Boolean).map(JSON.parse).filter(row=>row.type==='log');
const hostedLogRows=logRows.length;
const latestHostedLogAt=logRows.map(row=>row.data?.timestamp).filter(value=>typeof value==='string').sort().at(-1)??null;
const newestJobId=recentJobIds.at(-1);
const latestJobTerminalAt=Number(JSON.parse(payloads.find(payload=>payload.source===`/v1/jobs/${newestJobId}`).text).data?.terminal_at);
assert(Number.isSafeInteger(latestJobTerminalAt)&&latestJobTerminalAt>0);
const hostedLogCoversNewestJob=latestHostedLogAt!==null&&Date.parse(latestHostedLogAt)>=latestJobTerminalAt*1000;
const newestJobLogStages=new Set(logRows.flatMap(row=>{try{const message=JSON.parse(String(row.data?.message??''));return String(message.jobId)===newestJobId?[message.stage]:[];}catch{return [];}}));
const newestJobProofLogsPresent=newestJobLogStages.has('PROVING_LOCAL')&&newestJobLogStages.has('SETTLED_ON_CHAIN');
let hostedLogMatches=0;
for(const sentinel of sentinels)if(logText.includes(sentinel))hostedLogMatches++;
for(const total of privateTotals)if(new RegExp(`(?<![0-9])${total}(?![0-9])`).test(logText))privateTotalMatches++;
const privateKeys=new Set(['salt','values','witness','privateTotal','private_total','secretKey','secret_key']);
const allowedLogKeys=new Set(['stage','result','jobId','hash','answer','snapshotVersion','deploymentId','provider','knownServices','refreshServices','refreshLeadSeconds','serviceId','version']);
let hostedLogSchemaViolations=0,longSlotValueMatches=0;
for(const row of logRows){
  if(row.data?.source!=='daemon'||row.data?.truncated)hostedLogSchemaViolations++;
  const message=String(row.data?.message??'');
  if(/(?:salt|values|witness|private[_-]?total|secret[_-]?key)/i.test(message))hostedLogSchemaViolations++;
  for(const snapshot of snapshots)for(const value of snapshot.values){const slot=String(value);if(slot.length>=5&&new RegExp(`(?<![0-9])${slot}(?![0-9])`).test(message))longSlotValueMatches++;}
  if(message.startsWith('{')){
    let parsed;try{parsed=JSON.parse(message);}catch{hostedLogSchemaViolations++;continue;}
    if(Object.keys(parsed).some(key=>!allowedLogKeys.has(key)))hostedLogSchemaViolations++;
    if(containsPrivateField(parsed)||Object.keys(parsed).some(key=>privateKeys.has(key)))hostedLogSchemaViolations++;
  }
}
const apiLogPath='/tmp/blindsignal-api-log-audit.jsonl';
const apiLogText=existsSync(apiLogPath)?readFileSync(apiLogPath,'utf8'):'';
const apiLogRows=apiLogText.split('\n').filter(Boolean).length;
let apiLogMatches=0;
for(const sentinel of sentinels)if(apiLogText.includes(sentinel))apiLogMatches++;
for(const total of privateTotals)if(new RegExp(`(?<![0-9])${total}(?![0-9])`).test(apiLogText))privateTotalMatches++;
if(publicPayloadMatches||trackedFileMatches||privateFieldKeys)console.error(JSON.stringify({publicPayloadMatches,trackedFileMatches,privateFieldKeySources}));
assert.equal(publicPayloadMatches,0);assert.equal(trackedFileMatches,0);assert.equal(privateFieldKeys,0);
assert.equal(databaseMatches,0);assert.equal(databasePrivateFieldKeys,0);assert.equal(hostedLogMatches,0);
assert.equal(databasePrivateTotalMatches,0);
assert.equal(apiLogMatches,0);
assert.equal(hostedLogSchemaViolations,0);assert.equal(longSlotValueMatches,0);assert.equal(privateTotalMatches,0);
const result={date:new Date().toISOString(),network:'Stellar Testnet',receiptJobsChecked:['10','34','39','42','43','44','45','46','47',...recentJobIds],privateSnapshotsChecked:snapshots.length,highEntropyAndWholeWitnessSentinels:sentinels.length,privateKeySentinels:privateKeySentinels.length,privateTotalsChecked:privateTotals.length,publicPayloadsChecked:payloads.length,trackedFilesChecked:tracked.length,databaseRowsChecked,hostedLogRows,latestHostedLogAt,latestJobTerminalAt:new Date(latestJobTerminalAt*1000).toISOString(),hostedLogCoversNewestJob,newestJobProofLogsPresent,apiLogRows,publicPayloadMatches,trackedFileMatches,privateFieldKeys,databaseMatches,databasePrivateFieldKeys,databasePrivateTotalMatches,hostedLogMatches,apiLogMatches,hostedLogSchemaViolations,longSlotValueMatches,privateTotalMatches,hostedLogsAvailable:hostedLogRows>0,partialPass:!hostedLogCoversNewestJob||!newestJobProofLogsPresent};
json('docs/evidence/privacy-sentinel.json',result);
console.log(JSON.stringify(result,null,2));
