import assert from 'node:assert/strict';
import {commitment,FIELD} from '../../packages/zk/encoding.mjs';
import {rotatedSnapshot,snapshotForVersion} from '../../apps/provider/src/snapshot-rotation.ts';

const base={values:Array.from({length:16},(_,i)=>String(i+1)),salt:'123456789123456789123456789',scope_tag:'987654321',snapshot_version:'3',template_id:'1',root:''};
base.root=await commitment(base);
const version4=await rotatedSnapshot(base,4n,'a'.repeat(64),1n);
assert.deepEqual(version4,await rotatedSnapshot(base,4n,'a'.repeat(64),1n),'a restarted provider reconstructs identical private snapshot');
assert.equal(version4.root,await commitment(version4));
assert.equal((await snapshotForVersion({'3':base},4n,'a'.repeat(64),1n)).root,version4.root);
assert.notEqual((await rotatedSnapshot(base,5n,'a'.repeat(64),1n)).salt,version4.salt,'versions have distinct blinding salts');
assert.notEqual((await rotatedSnapshot(base,4n,'b'.repeat(64),1n)).salt,version4.salt,'deployments cannot reuse derived salts');
assert.notEqual((await rotatedSnapshot(base,4n,'a'.repeat(64),2n)).salt,version4.salt,'services cannot reuse derived salts');
assert.ok(BigInt(version4.salt)>0n&&BigInt(version4.salt)<FIELD,'derived salt is canonical without modulo reduction');
await assert.rejects(rotatedSnapshot({...base,root:'1'},4n,'a'.repeat(64),1n),/ROTATION_BASE_MISMATCH/);
await assert.rejects(snapshotForVersion({'4':{...version4,root:'1'}},4n,'a'.repeat(64),1n),/EXPLICIT_SNAPSHOT_MISMATCH/);
await assert.rejects(rotatedSnapshot(base,3n,'a'.repeat(64),1n),/ROTATION_VERSION_INVALID/);
console.log(JSON.stringify({checks:10,passed:true,scope:'synthetic in-memory fixture; no private provider records or network writes'}));
