import { mkdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { SIGNALS } from '../packages/zk/encoding.mjs';
mkdirSync('circuits/build', { recursive: true });
execFileSync('pnpm', ['exec', 'circom2', 'circuits/threshold_sum_v1.circom', '--r1cs', '--wasm', '--sym', '--inspect', '-l', 'node_modules', '-o', 'circuits/build'], { stdio: 'inherit' });
const symbols = readFileSync('circuits/build/threshold_sum_v1.sym', 'utf8').trim().split('\n');
const publicNames = symbols.slice(0, 8).map(line => line.split(',')[3].replace('main.', ''));
if (JSON.stringify(publicNames) !== JSON.stringify(SIGNALS)) throw new Error('PUBLIC_SIGNAL_ORDER_DRIFT');
console.log('Compiler public signal order verified:', publicNames.join(', '));
