import assert from 'node:assert/strict';
import {classifyTransactionError} from '../../apps/web/lib/transaction-state.ts';

const hash='a'.repeat(64);
assert.equal(classifyTransactionError(new Error(`TX_REJECTED:${hash}`),hash),'FAILED');
assert.equal(classifyTransactionError(new Error(`TX_FAILED:${hash}`),hash),'FAILED');
assert.equal(classifyTransactionError(new Error(`TX_FAILED:${'b'.repeat(64)}`),hash),'PENDING');
assert.equal(classifyTransactionError(new Error('RPC_UNAVAILABLE'),hash),'PENDING');
assert.equal(classifyTransactionError(new Error('TX_SIMULATION_FAILED'),null),'REVIEW');
console.log(JSON.stringify({checks:5,passed:true,scope:'definitive transaction failure versus ambiguous RPC result'}));
