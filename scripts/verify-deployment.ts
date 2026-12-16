import { readFileSync } from 'node:fs';
import { BlindSignalClient } from '../packages/sdk/src/index.js';

const manifest = JSON.parse(readFileSync(new URL('../deployments/testnet.json', import.meta.url), 'utf8'));
const client = new BlindSignalClient(manifest);
await client.verifyDeployment();
const [ledger, counters, accounting] = await Promise.all([
  client.server.getLatestLedger(),
  client.getCounters(),
  client.getAccounting(),
]);
console.log(JSON.stringify({
  network: 'testnet',
  deploymentId: client.deployment.deploymentId,
  protocolId: client.deployment.protocolId,
  verifierId: client.deployment.verifierId,
  officialUsdcSac: client.deployment.asset.sac,
  ledger: ledger.sequence,
  counters,
  accounting,
  verified: true,
}, (_key, value) => typeof value === 'bigint' ? value.toString() : value));
