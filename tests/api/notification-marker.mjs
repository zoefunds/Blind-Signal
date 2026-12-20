import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import postgres from 'postgres';
import {Keypair} from '@stellar/stellar-sdk';
import {createApp} from '../../apps/api/src/app.ts';
import {deployment} from '../../apps/api/src/runtime.ts';

const directory=mkdtempSync(join(tmpdir(),'blindsignal-notifications-'));
const token='a'.repeat(64);
const hash=value=>createHash('sha256').update(value).digest('hex');
const listener=createServer();
const port=await new Promise((resolve,reject)=>listener.once('error',reject).listen(0,'127.0.0.1',()=>resolve(listener.address().port)));
await new Promise(resolve=>listener.close(resolve));
let started=false,sql,app;
try {
  execFileSync('initdb',['-D',directory,'-A','trust','--no-instructions'],{stdio:'ignore'});
  execFileSync('pg_ctl',['-D',directory,'-o',`-h 127.0.0.1 -p ${port}`,'-w','start'],{stdio:'ignore'});
  started=true;
  sql=postgres(`postgres://127.0.0.1:${port}/postgres`,{max:3,prepare:false});
  for(const file of ['0001_public_read_model.sql','0002_preferences.sql','0004_notification_ledger.sql','0009_notification_event_marker.sql']){
    await sql.unsafe(readFileSync(`apps/api/migrations/${file}`,'utf8'));
  }
  const address=Keypair.random().publicKey();
  await sql`INSERT INTO deployments(id,manifest) VALUES(${deployment.deploymentId},${sql.json({network:'testnet'})})`;
  await sql`INSERT INTO sessions(token_hash,address,deployment_id,csrf_hash,expires_at) VALUES(${hash(token)},${address},${deployment.deploymentId},${hash('csrf')},now()+interval '1 hour')`;
  await sql`INSERT INTO chain_objects(deployment_id,kind,id,data,ledger) VALUES(${deployment.deploymentId},'job','1',${sql.json({terms:{buyer:address,provider:'other'}})},100)`;
  async function event(id){await sql`INSERT INTO chain_events(deployment_id,id,tx_hash,ledger,data) VALUES(${deployment.deploymentId},${id},${'0'.repeat(64)},100,${sql.json({data:{id:'1',kind:'job_funded'}})})`;}
  const firstId='0000000000000000100-0000000000',secondId='0000000000000000100-0000000001';
  await event(firstId);
  app=createApp(sql);
  await app.ready();
  const request=async(method,url)=>{const response=await app.inject({method,url,headers:{authorization:`Bearer ${token}`}});assert.equal(response.statusCode,200,response.body);return response.json();};
  const before=await request('GET','/v1/me/notifications');
  assert.equal(before.hasUnread,true);
  assert.equal(before.data[0].unread,true);
  const marked=await request('POST','/v1/me/notifications/read');
  assert.equal(marked.readThroughLedger,100);
  assert.equal(marked.readThroughEventId,firstId);
  await event(secondId);
  const laterSameLedger=await request('GET','/v1/me/notifications');
  assert.equal(laterSameLedger.hasUnread,true);
  assert.equal(laterSameLedger.data[0].id,secondId);
  assert.equal(laterSameLedger.data[0].unread,true);
  assert.equal(laterSameLedger.data[1].unread,false);
  const markedAgain=await request('POST','/v1/me/notifications/read');
  assert.equal(markedAgain.readThroughEventId,secondId);
  const after=await request('GET','/v1/me/notifications');
  assert.equal(after.hasUnread,false);
  assert(after.data.every(row=>!row.unread));
  await sql`UPDATE user_preferences SET notifications_seen_event_id=NULL WHERE deployment_id=${deployment.deploymentId} AND address=${address}`;
  const legacy=await request('GET','/v1/me/notifications');
  assert.equal(legacy.hasUnread,false,'legacy ledger-only marker retains prior meaning');
  console.log(JSON.stringify({isolatedLocalPostgres:true,syntheticEvents:true,sameLedgerLateEventUnread:true,secondMarkClearsUnread:true,legacyMarkerPreserved:true,passed:true}));
} finally {
  if(app)await app.close();
  if(sql)await sql.end();
  if(started)execFileSync('pg_ctl',['-D',directory,'-m','immediate','-w','stop'],{stdio:'ignore'});
  rmSync(directory,{recursive:true,force:true});
}
