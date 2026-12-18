import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs';

const marker='private/active-demo-recording.json';
assert(!existsSync(marker),'Inspect the existing active demo recording before testing reentry');
const fixture=JSON.stringify({runId:'guard-test-no-transaction'});
let created=false;
try{
  writeFileSync(marker,fixture,{mode:0o600,flag:'wx'});created=true;
  const result=spawnSync('pnpm',['demo:testnet','guard-test'],{encoding:'utf8',timeout:30000});
  const output=`${result.stdout??''}${result.stderr??''}`;
  assert.notEqual(result.status,0,'An active demo recording must block a new run');
  assert.match(output,/DEMO_RECONCILIATION_REQUIRED:guard-test-no-transaction/);
  assert(!output.includes('NEW PURCHASE'),'The blocked run must not enter the purchase scene');
  console.log('PASS: active demo recording blocks a new financial run before network preflight');
}finally{
  if(created){assert.equal(readFileSync(marker,'utf8'),fixture,'Active demo marker changed during test; inspect it before removing');unlinkSync(marker);}
}
