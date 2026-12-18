import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs';

const marker='private/active-smoke.json';
assert(!existsSync(marker),'Inspect the existing active smoke run before testing reentry');
const fixture=JSON.stringify({run:'guard-test-no-transaction'});
let created=false;
try{
  writeFileSync(marker,fixture,{mode:0o600,flag:'wx'});created=true;
  const result=spawnSync('pnpm',['smoke:testnet'],{encoding:'utf8',timeout:30000});
  const output=`${result.stdout??''}${result.stderr??''}`;
  assert.notEqual(result.status,0,'An active smoke run must block a new run');
  assert.match(output,/SMOKE_RUN_RECONCILIATION_REQUIRED:guard-test-no-transaction/);
  assert(!output.includes('submitted'),'The blocked run must not submit a transaction');
  console.log('PASS: active smoke run blocks a new financial run before submission');
}finally{
  if(created){assert.equal(readFileSync(marker,'utf8'),fixture,'Active smoke marker changed during test; inspect it before removing');unlinkSync(marker);}
}
