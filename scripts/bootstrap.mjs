import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const expectedPnpm = packageJson.packageManager.split('@')[1];
const nodeMajor = Number(process.versions.node.split('.')[0]);
if (nodeMajor < 22) throw new Error('NODE_22_OR_NEWER_REQUIRED');
const version = (binary, args) => {
  const result = spawnSync(binary, args, { encoding: 'utf8' });
  if (result.error || result.status !== 0) throw new Error(`${binary.toUpperCase()}_UNAVAILABLE`);
  return result.stdout.trim();
};
const pnpm = version('pnpm', ['--version']);
if (pnpm !== expectedPnpm) throw new Error(`PNPM_VERSION_MISMATCH: expected ${expectedPnpm}, found ${pnpm}`);
const rust = version('rustc', ['+stable', '--version']);
const cargo = version('cargo', ['--version']);
for (const args of [['scripts/download-public-artifacts.mjs'], ['scripts/verify-artifacts.mjs']]) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
console.log(JSON.stringify({ node: process.version, pnpm, rust, cargo, network: 'Stellar Testnet', artifacts: 'verified' }));
