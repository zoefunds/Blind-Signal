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

const directory=mkdtempSync(join(tmpdir(),'blindsignal-provider-directory-'));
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
  const first=Keypair.random().publicKey(),second=Keypair.random().publicKey();
  const otherDeployment='isolated-other-deployment';
  for(const id of [deployment.deploymentId,otherDeployment])await sql`INSERT INTO deployments(id,manifest) VALUES(${id},${sql.json({network:'testnet'})})`;
  async function object(namespace,kind,id,data){await sql`INSERT INTO chain_objects(deployment_id,kind,id,data,ledger) VALUES(${namespace},${kind},${id},${sql.json(data)},100)`;}
  await object(deployment.deploymentId,'provider',first,{address:first,active:true,created_at:'2'});
  await object(deployment.deploymentId,'provider',second,{address:second,active:false,created_at:'1'});
  await object(deployment.deploymentId,'service','1',{provider:first,active:true});
  await object(deployment.deploymentId,'service','2',{provider:first,active:false});
  await object(otherDeployment,'service','3',{provider:first,active:true});
  app=createApp(sql);await app.ready();
  async function page(cursor){const response=await app.inject({method:'GET',url:`/v1/providers?limit=1&cursor=${cursor}`});assert.equal(response.statusCode,200,response.body);return response.json();}
  const firstPage=await page(0);
  assert.equal(firstPage.data[0].address,first);
  assert.equal(firstPage.data[0].serviceCount,'2');
  assert.equal(firstPage.data[0].activeServiceCount,'1');
  assert.equal(firstPage.nextCursor,1);
  const secondPage=await page(firstPage.nextCursor);
  assert.equal(secondPage.data[0].address,second);
  assert.equal(secondPage.data[0].serviceCount,'0');
  assert.equal(secondPage.data[0].activeServiceCount,'0');
  assert.equal(secondPage.nextCursor,null);
  assert.equal((await page(2)).data.length,0);
  const token='b'.repeat(64),digest=value=>createHash('sha256').update(value).digest('hex');
  await sql`INSERT INTO sessions(token_hash,address,deployment_id,csrf_hash,expires_at) VALUES(${digest(token)},${first},${deployment.deploymentId},${digest('csrf')},now()+interval '1 hour')`;
  const post=payload=>app.inject({method:'POST',url:'/v1/provider-metadata',headers:{authorization:`Bearer ${token}`},payload});
  assert.equal((await app.inject({method:'POST',url:'/v1/provider-metadata',payload:{title:'No auth',description:'Public'}})).statusCode,401);
  for(const payload of [{title:'xx',description:'Public'},{title:'<svg>',description:'Public'},{title:'Test provider',description:'x'.repeat(2001)},{title:'Test provider',description:'Public',address:second}])assert.equal((await post(payload)).statusCode,400);
  const saved=await post({title:'Test provider',description:'Public synthetic profile'});
  assert.equal(saved.statusCode,200,saved.body);
  const profile=saved.json();assert.equal(digest(profile.canonical),profile.hash);
  assert.equal(JSON.parse(profile.canonical).address,first);
  assert.equal((await page(0)).data[0].metadata,null,'unpublished metadata must not appear');
  await sql`UPDATE chain_objects SET data=data || ${sql.json({metadata_hash:{$bytes:profile.hash}})} WHERE deployment_id=${deployment.deploymentId} AND kind='provider' AND id=${first}`;
  assert.equal((await page(0)).data[0].metadata.title,'Test provider');
  await sql`UPDATE chain_objects SET data=data || ${sql.json({metadata_hash:{$bytes:profile.hash}})} WHERE deployment_id=${deployment.deploymentId} AND kind='provider' AND id=${second}`;
  assert.equal((await page(1)).data[0].metadata,null,'foreign provider metadata is not attached');
  const updated=await post({title:'Updated provider',description:'New public version'});
  assert.equal(updated.statusCode,200);assert.notEqual(updated.json().hash,profile.hash);
  assert.equal((await page(0)).data[0].metadata.title,'Test provider','new metadata is not published until chain hash changes');
  assert.equal((await app.inject({method:'GET',url:`/v1/metadata/${profile.hash}`})).json().canonical,profile.canonical);
  await sql`UPDATE public_metadata SET data=data || ${sql.json({title:'Tampered'})} WHERE hash=${profile.hash}`;
  assert.equal((await page(0)).data[0].metadata,null,'modified JSON must not pass the committed canonical hash');
  console.log(JSON.stringify({isolatedLocalPostgres:true,syntheticFixtures:true,counts:true,zeroServices:true,deploymentIsolation:true,pagination:true,profileAuth:true,profileValidation:true,addressBinding:true,publishedHashBinding:true,immutableVersions:true,passed:true}));
} finally {
  if(app)await app.close();
  if(sql)await sql.end();
  if(started)execFileSync('pg_ctl',['-D',directory,'-m','immediate','-w','stop'],{stdio:'ignore'});
  rmSync(directory,{recursive:true,force:true});
}
