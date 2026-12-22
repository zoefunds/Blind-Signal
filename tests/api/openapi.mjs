import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';
import { deployment } from '../../apps/api/src/runtime.ts';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import postgres from 'postgres';
import { createApp } from '../../apps/api/src/app.ts';
import { wire } from '../../packages/schemas/src/index.ts';
import { openapiDocument } from '../../apps/api/src/openapi.ts';

// Official OpenAPI structural schema, retrieved from
// https://spec.openapis.org/oas/3.1/schema/2022-10-07 on 2026-12-22.
const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
// This unextended structural schema uses a single dynamic anchor. Resolve it
// explicitly because Ajv does not correctly scope nested dynamic anchors here.
// Actual operation schemas are compiled separately below, with their refs intact.
const structural = JSON.parse(readFileSync('tests/api/fixtures/openapi-3.1-schema.json', 'utf8'), (key, value) => {
  if (value && typeof value === 'object' && value.$dynamicRef === '#meta') return { $ref: '#/$defs/schema' };
  if (key === '$dynamicAnchor') return undefined;
  return value;
});
ajv.addFormat('media-range', /^[^\s/]+\/[^\s]+$/);
const validateDocument = ajv.compile(structural);
assert.ok(validateDocument(openapiDocument), JSON.stringify(validateDocument.errors?.slice(0, 5)));
assert.deepEqual(JSON.parse(readFileSync('docs/openapi.json', 'utf8')), openapiDocument);
assert.deepEqual(wire({ at: new Date('2026-12-22T00:00:00Z'), nested: [new Date('2026-12-21T00:00:00Z')], amount: 5n, bytes: new Uint8Array([1, 2]) }), { at: '2026-12-22T00:00:00.000Z', nested: ['2026-12-21T00:00:00.000Z'], amount: '5', bytes: { $bytes: '0102' } });
const operations = Object.entries(openapiDocument.paths).flatMap(([path, methods]) => Object.entries(methods).map(([method, op]) => ({ path, method, op })));
assert.equal(new Set(operations.map(({ op }) => op.operationId)).size, operations.length);
const validators = new Map();
for (const { path, method, op } of operations) {
  for (const param of op.parameters) ajv.compile({ ...param.schema, components: openapiDocument.components });
  if (op.requestBody) ajv.compile({ ...op.requestBody.content['application/json'].schema, components: openapiDocument.components });
  for (const [status, response] of Object.entries(op.responses)) for (const [media, { schema }] of Object.entries(response.content)) {
    const validate = ajv.compile({ ...schema, components: openapiDocument.components });
    validators.set(`${method} ${path} ${status} ${media}`, validate);
  }
}
function check(method, path, status, body) {
  const validate = validators.get(`${method} ${path} ${status} application/json`);
  assert.ok(validate, `Missing response schema ${method} ${path} ${status}`);
  assert.ok(validate(body), `${method} ${path} ${status}: ${JSON.stringify(validate.errors?.slice(0, 5))}`);
}
const directory = mkdtempSync(join(tmpdir(), 'blindsignal-openapi-'));
const listener = createServer();
const port = await new Promise((resolve, reject) => listener.once('error', reject).listen(0, '127.0.0.1', () => resolve(listener.address().port)));
await new Promise(resolve => listener.close(resolve));
let started = false, sql, app;
try {
  execFileSync('initdb', ['-D', directory, '-A', 'trust', '--no-instructions'], { stdio: 'ignore' });
  execFileSync('pg_ctl', ['-D', directory, '-o', `-h 127.0.0.1 -p ${port}`, '-w', 'start'], { stdio: 'ignore' });
  started = true;
  sql = postgres(`postgres://127.0.0.1:${port}/postgres`, { max: 2, prepare: false });
  for (const file of readdirSync('apps/api/migrations').filter(file => file.endsWith('.sql')).sort()) await sql.unsafe(readFileSync(`apps/api/migrations/${file}`, 'utf8'));
  await sql`INSERT INTO deployments(id,manifest) VALUES(${deployment.deploymentId},${sql.json({ network: 'testnet' })})`;
  await sql`INSERT INTO chain_events(deployment_id,id,tx_hash,ledger,data,created_at) VALUES(${deployment.deploymentId},'isolated-schema-event',${'a'.repeat(64)},1,${sql.json({ unknown: true })},'2026-12-22T00:00:00Z')`;
  app = createApp(sql);
  await app.ready();
  const preflight = await app.inject({ method: 'OPTIONS', url: '/v1/me', headers: { origin: process.env.APP_ORIGIN ?? 'http://localhost:3000', 'access-control-request-method': 'PATCH' } });
  assert.equal(preflight.statusCode, 204);
  assert.ok(preflight.headers['access-control-allow-methods'].split(',').includes('PATCH'));
  const denied = await app.inject({ method: 'OPTIONS', url: '/v1/me', headers: { origin: 'https://not-allowed.invalid' } });
  assert.equal(denied.statusCode, 403);
  // Bidirectional coverage against real Fastify registration, including loop-generated routes.
  for (const [method, path, status, payload] of [
    ['get', '/healthz', 200], ['get', '/openapi.json', 200], ['get', '/v1/config', 200],
    ['get', '/v1/auth/session', 401], ['post', '/v1/provider-metadata', 401, { title: 'Public profile', description: 'Synthetic' }],
    ['post', '/v1/quotes', 400, { serviceId: '0', threshold: '1' }],
    ['get', '/v1/services', 400, undefined],
    ['get', '/v1/explorer/events', 200],
  ]) {
    const url = path === '/v1/services' ? `${path}?limit=101` : path;
    const response = await app.inject({ method: method.toUpperCase(), url, ...(payload ? { payload } : {}) });
    assert.equal(response.statusCode, status, response.body);
    check(method, path, status, response.json());
    if (path === '/openapi.json') assert.deepEqual(response.json(), openapiDocument);
  }
  const account = Keypair.random().publicKey();
  const token = 'b'.repeat(64); // Isolated database session fixture, never a deployed credential.
  const digest = value => createHash('sha256').update(value).digest('hex');
  await sql`INSERT INTO sessions(token_hash,address,deployment_id,csrf_hash,expires_at) VALUES(${digest(token)},${account},${deployment.deploymentId},${digest('isolated-csrf')},now()+interval '1 hour')`;
  const headers = { authorization: `Bearer ${token}` };
  for (const [method, path, payload] of [
    ['get', '/v1/me'],
    ['patch', '/v1/me', { display_name: 'Schema test', bio: 'Isolated test database', reduced_motion: true, compact_tables: false }],
    ['get', '/v1/me'],
    ['get', '/v1/me/notifications'],
    ['post', '/v1/me/notifications/read'],
    ['post', '/v1/provider-metadata', { title: 'Schema provider', description: 'Isolated public test profile' }],
  ]) {
    const response = await app.inject({ method: method.toUpperCase(), url: path, headers, ...(payload ? { payload } : {}) });
    assert.equal(response.statusCode, 200, response.body);
    check(method, path, 200, response.json());
  }
  // Coverage guard must reject undocumented routes, not merely count a known list.
  const extra = createApp(postgres(`postgres://127.0.0.1:${port}/postgres`, { max: 1, prepare: false }));
  extra.get('/undocumented-test-only', () => ({ testOnly: true }));
  try { await assert.rejects(extra.ready(), /OPENAPI_ROUTE_COVERAGE_MISMATCH/); } finally { await extra.close(); }
  console.log(JSON.stringify({ operations: operations.length, structuralSchema: true, allResponseSchemasCompiled: true, routeCoverage: true, undocumentedRouteRejected: true, localResponses: 14, dateSerialization: true, corsPreflight: true, signatures: 0, broadcasts: 0 }));
} finally {
  if (app) await app.close(); else if (sql) await sql.end();
  if (started) execFileSync('pg_ctl', ['-D', directory, '-m', 'immediate', 'stop'], { stdio: 'ignore' });
  rmSync(directory, { recursive: true, force: true });
}
if (process.argv.includes('--live')) {
  const origin = process.env.API_ORIGIN ?? 'https://blind-signal-api.vercel.app';
  const provider = 'GBGEDUWQXKYB5P5T7PB6Z46J3B4LH4M27CXQG4U3T7ZX2MA4C6D7PMSC';
  const reads = [
    ['/openapi.json', '/openapi.json'], ['/healthz', '/healthz'], ['/readyz', '/readyz'], ['/v1/config', '/v1/config'], ['/v1/funding/usdc', '/v1/funding/usdc'],
    ['/v1/services', '/v1/services'], ['/v1/jobs', '/v1/jobs'], ['/v1/vaults', '/v1/vaults'], ['/v1/providers', '/v1/providers'],
    ['/v1/services/1', '/v1/services/{id}'], ['/v1/services/1/snapshots', '/v1/services/{id}/snapshots'],
    ['/v1/jobs/63', '/v1/jobs/{id}'], ['/v1/jobs/63/receipt', '/v1/jobs/{id}/receipt'], ['/v1/jobs/63/proof', '/v1/jobs/{id}/proof'],
    ['/v1/jobs/63/telemetry', '/v1/jobs/{id}/telemetry'], ['/v1/vaults/1', '/v1/vaults/{id}'],
    ['/v1/explorer/events', '/v1/explorer/events'], ['/v1/explorer/stats', '/v1/explorer/stats'],
    [`/v1/wallets/${provider}/status`, '/v1/wallets/{address}/status'],
    ['/v1/transactions/139c6fe567097e76bf56559759e65ae83eed41e2eb74c4ed0b9f8dda4a1a4693', '/v1/transactions/{hash}'],
  ];
  let count = 0;
  for (const [url, path] of reads) {
    const response = await fetch(`${origin}${url}`, { signal: AbortSignal.timeout(30000) });
    assert.equal(response.status, 200, `${url} ${response.status}`);
    const body = await response.json();
    check('get', path, 200, body);
    if (path === '/v1/providers') {
      for (const row of body.data) for (const suffix of ['', '/stats', '/earnings', '/presence']) {
        const detail = await fetch(`${origin}/v1/providers/${row.address}${suffix}`, { signal: AbortSignal.timeout(30000) });
        assert.equal(detail.status, 200);
        check('get', `/v1/providers/{address}${suffix}`, 200, await detail.json()); count++;
      }
    }
    count++;
  }
  const quoted = await fetch(`${origin}/v1/quotes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ serviceId: '1', threshold: '1000' }), signal: AbortSignal.timeout(30000) });
  assert.equal(quoted.status, 200);
  check('post', '/v1/quotes', 200, await quoted.json());
  console.log(JSON.stringify({ liveReadsValidated: count, authoritativeQuotes: 1, signatures: 0, broadcasts: 0, scope: 'Public reads only; authenticated mutation schemas are not live end-to-end acceptance.' }));
}
