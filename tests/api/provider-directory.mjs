import assert from 'node:assert/strict';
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
  console.log(JSON.stringify({isolatedLocalPostgres:true,syntheticFixtures:true,counts:true,zeroServices:true,deploymentIsolation:true,pagination:true,passed:true}));
} finally {
  if(app)await app.close();
  if(sql)await sql.end();
  if(started)execFileSync('pg_ctl',['-D',directory,'-m','immediate','-w','stop'],{stdio:'ignore'});
  rmSync(directory,{recursive:true,force:true});
}
