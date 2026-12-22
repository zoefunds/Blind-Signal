import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import postgres from 'postgres';
import {createApp} from '../../apps/api/src/app.ts';
import {deployment} from '../../apps/api/src/runtime.ts';

const directory=mkdtempSync(join(tmpdir(),'blindsignal-snapshot-history-'));
const listener=createServer();
const port=await new Promise((resolve,reject)=>listener.once('error',reject).listen(0,'127.0.0.1',()=>resolve(listener.address().port)));
await new Promise(resolve=>listener.close(resolve));
let started=false,sql,app;
try {
  execFileSync('initdb',['-D',directory,'-A','trust','--no-instructions'],{stdio:'ignore'});
  execFileSync('pg_ctl',['-D',directory,'-o',`-h 127.0.0.1 -p ${port}`,'-w','start'],{stdio:'ignore'});
  started=true;
  sql=postgres(`postgres://127.0.0.1:${port}/postgres`,{max:3,prepare:false});
  for(const file of ['0001_public_read_model.sql']){
    await sql.unsafe(readFileSync(`apps/api/migrations/${file}`,'utf8'));
  }
  await sql`INSERT INTO deployments(id,manifest) VALUES(${deployment.deploymentId},${sql.json({network:'testnet'})})`;
  async function snapshot(service,version){await sql`INSERT INTO chain_objects(deployment_id,kind,id,data,ledger) VALUES(${deployment.deploymentId},'snapshot',${service+':'+version},${sql.json({data:{version:String(version)},registered_at:'100'})},100)`;}
  for(let version=1;version<=110;version++)await snapshot('1',version);
  await snapshot('2',111);
  app=createApp(sql);await app.ready();
  const get=async(query='')=>{const response=await app.inject({method:'GET',url:'/v1/services/1/snapshots?limit=12'+query});assert.equal(response.statusCode,200,response.body);return response.json();};
  let page=await get(),versions=page.data.map(row=>row.data.version);
  assert.equal(versions[0],'110');assert.equal(page.nextBeforeVersion,'99');
  await snapshot('1',111);
  while(page.nextBeforeVersion!==null){page=await get('&beforeVersion='+page.nextBeforeVersion);versions.push(...page.data.map(row=>row.data.version));}
  assert.deepEqual(versions,Array.from({length:110},(_,index)=>String(110-index)));
  assert.equal((await get()).data[0].data.version,'111');
  assert.equal((await get('&beforeVersion=1')).data.length,0);
  for(const query of ['limit=101','limit=0','beforeVersion=-1','beforeVersion=1.5','unknown=1']){
    const response=await app.inject({method:'GET',url:'/v1/services/1/snapshots?'+query});assert.equal(response.statusCode,400,response.body);
  }
  console.log(JSON.stringify({isolatedLocalPostgres:true,syntheticSnapshots:true,versionsTraversed:110,newSnapshotDuringPagination:true,noDuplicatesOrOmissions:true,serviceIsolation:true,invalidQueriesRejected:true,passed:true}));
} finally {
  if(app)await app.close();
  if(sql)await sql.end();
  if(started)execFileSync('pg_ctl',['-D',directory,'-m','immediate','-w','stop'],{stdio:'ignore'});
  rmSync(directory,{recursive:true,force:true});
}
