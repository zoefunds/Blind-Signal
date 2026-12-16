import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const mode = process.argv[2];
if (mode !== 'dev' && mode !== 'demo') throw new Error('USAGE: node scripts/run-stack.mjs dev|demo');
const manifest = JSON.parse(readFileSync(new URL('../deployments/testnet.json', import.meta.url), 'utf8'));
if (manifest.network !== 'testnet' || manifest.networkPassphrase !== 'Test SDF Network ; September 2015')
  throw new Error('TESTNET_MANIFEST_REQUIRED');
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL_REQUIRED: set a PostgreSQL URL in your shell before running the stack');
const database = new URL(databaseUrl);
if (!['postgres:', 'postgresql:'].includes(database.protocol)) throw new Error('POSTGRESQL_URL_REQUIRED');
if (!['localhost', '127.0.0.1', '::1'].includes(database.hostname) && process.env.BLINDSIGNAL_ALLOW_REMOTE_DB !== '1')
  throw new Error('REMOTE_DB_REQUIRES_BLINDSIGNAL_ALLOW_REMOTE_DB=1: stack startup runs migrations');
const port = (key, fallback) => {
  const value = Number(process.env[key] ?? fallback);
  if (!Number.isInteger(value) || value < 1024 || value > 65535) throw new Error(`${key}_INVALID`);
  return value;
};
const apiPort = port('API_PORT', 3001), webPort = port('WEB_PORT', 3000);
if (apiPort === webPort) throw new Error('API_PORT_AND_WEB_PORT_MUST_DIFFER');
const env = {
  ...process.env,
  PORT: String(apiPort),
  API_ORIGIN: `http://127.0.0.1:${apiPort}`,
  APP_ORIGIN: `http://localhost:${webPort}`,
};
const pnpm = (args, options = {}) => spawnSync('pnpm', args, { cwd: new URL('..', import.meta.url), env, stdio: 'inherit', ...options });
for (const args of [['db:migrate'], ['db:seed-metadata'], ...(mode === 'demo' ? [['web:build']] : [])]) {
  const result = pnpm(args);
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
const services = [
  ['api', ['api:dev']],
  ['indexer', ['indexer:watch']],
  ['web', ['--filter', '@blindsignal/web', 'exec', 'next', mode === 'demo' ? 'start' : 'dev', '-p', String(webPort)]],
];
const children = new Map();
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children.values()) {
    if (!child.pid) continue;
    try { process.kill(-child.pid, 'SIGTERM'); } catch { try { child.kill('SIGTERM'); } catch {} }
  }
  setTimeout(() => process.exit(code), 1200).unref();
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
for (const [name, args] of services) {
  const child = spawn('pnpm', args, { cwd: new URL('..', import.meta.url), env, stdio: 'inherit', detached: true });
  children.set(name, child);
  child.once('error', (error) => { console.error(`${name}: ${error.message}`); stop(1); });
  child.once('exit', (code, signal) => {
    if (!stopping) { console.error(`${name} exited unexpectedly (${code ?? signal})`); stop(code || 1); }
  });
}
console.log(`BlindSignal ${mode}: Stellar Testnet only`);
console.log(`Web http://localhost:${webPort} · API http://127.0.0.1:${apiPort} · indexing public Testnet events`);
console.log('The provider worker is separate and requires its own encrypted private snapshot and Testnet signer.');
