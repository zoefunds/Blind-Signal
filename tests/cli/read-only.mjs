import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';

const command = (...args) => execFileSync(process.execPath,
  ['--import=tsx', 'apps/cli/src/index.ts', ...args, '--json'],
  { encoding: 'utf8', timeout: 90000 });
let checks = 0;
assert.match(command('help'), /Stellar Testnet only/);
checks++;
const discovered = JSON.parse(command('discover', '--template', 'inventory', '--fresh'));
assert.equal(discovered.network, 'testnet');
assert(discovered.services.some(row => row.service.id === '1' && row.fresh));
checks++;
const quote = JSON.parse(command('quote', '--service', '1', '--threshold', '500'));
assert.equal(quote.quote.price, '5000000');
assert.equal(quote.quote.service_id, '1');
checks++;
const status = JSON.parse(command('status', '--job', '40'));
assert.equal(status.job.status, 2);
assert.equal(status.job.terms.service_id, '1');
checks++;
const receipt = JSON.parse(command('receipt', 'verify', '--job', '40'));
assert.equal(receipt.receipt.proofVerifiedOnChain, true);
assert.equal(receipt.receipt.publicBundleVerified, true);
checks++;
const blocked = spawnSync(process.execPath,
  ['--import=tsx', 'apps/cli/src/index.ts', 'purchase', '--service', '1',
    '--threshold', '500', '--wallet', 'nonexistent', '--intent', 'no-spend-check', '--json'],
  { encoding: 'utf8', timeout: 10000 });
assert.equal(blocked.status, 2);
assert.equal(JSON.parse(blocked.stderr.trim()).error, 'EXPLICIT_TESTNET_SPEND_CONFIRMATION_REQUIRED:--yes');
checks++;
console.log(JSON.stringify({ network: 'Stellar Testnet', mode: 'read-only CLI and no-spend guard', checks, passed: true }));
