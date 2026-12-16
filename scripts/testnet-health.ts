import { readFileSync } from 'node:fs';
import { BlindSignalClient } from '../packages/sdk/src/index.js';

const manifest = JSON.parse(readFileSync(new URL('../deployments/testnet.json', import.meta.url), 'utf8'));
const client = new BlindSignalClient(manifest);
await client.verifyDeployment();
const origin = process.env.BLINDSIGNAL_API_ORIGIN ?? 'https://blind-signal-api.vercel.app';
const url = new URL('/readyz', origin);
if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname))
  throw new Error('HEALTH_ORIGIN_MUST_USE_HTTPS');
const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
const body = await response.json();
const healthy = response.ok && body.ready === true && body.network === 'testnet' && body.coverageGap === false;
console.log(JSON.stringify({ origin: url.origin, httpStatus: response.status, ...body, deploymentVerified: true }));
if (!healthy) process.exitCode = 1;
