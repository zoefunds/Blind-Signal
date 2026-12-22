import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AgentObjective } from '../../../packages/schemas/src/index.js';
import { ManifestSchema } from '../../../packages/config/src/index.js';

// Documentation schemas only: runtime validation and contract authority are unchanged.
type Schema = Record<string, any>;
const str: Schema = { type: 'string' }, bool: Schema = { type: 'boolean' };
const integer = (minimum = 0, maximum?: number): Schema => ({ type: 'integer', minimum, ...(maximum === undefined ? {} : { maximum }) });
const text = (maxLength: number, minLength = 0): Schema => ({ type: 'string', minLength, maxLength });
const enumeration = (...values: (string | number)[]): Schema => ({ enum: values });
const literal = (value: unknown): Schema => ({ const: value });
const array = (items: Schema): Schema => ({ type: 'array', items });
const nullable = (schema: Schema): Schema => ({ anyOf: [schema, { type: 'null' }] });
const object = (properties: Record<string, Schema>, required = Object.keys(properties), additionalProperties = false): Schema => ({ type: 'object', properties, required, additionalProperties });
const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });
const decimal = { type: 'string', pattern: '^(0|[1-9][0-9]*)$', description: 'Nonnegative integer encoded as decimal text. Monetary atomic units have seven decimal places per USDC.' };
const id = { type: 'string', pattern: '^[1-9][0-9]{0,19}$', description: 'Canonical positive u64 decimal string, at most 18446744073709551615. The server enforces the numeric bound.' };
const address = { type: 'string', pattern: '^G[A-Z2-7]{55}$', description: 'Public Stellar account address; never supply a secret key.' };
const hash = { type: 'string', pattern: '^[a-f0-9]{64}$' };
const date = { type: 'string', format: 'date-time' };
const uuid = { type: 'string', format: 'uuid' };
const bytes = object({ $bytes: { type: 'string', pattern: '^[a-f0-9]{64}$' } });
const plain = (maxLength: number, minLength = 0) => ({ ...text(maxLength, minLength), pattern: '^[^<>]*$' });
const envelope = (data: Schema, extra: Record<string, Schema> = {}) => object({ data, deploymentId: hash, asOfLedger: integer(), indexedAt: nullable(date), coverageGap: bool, stale: bool, ...extra });
const page = (data: Schema) => envelope(array(data), { nextCursor: nullable(integer()) });
const query = (properties: Record<string, Schema>) => Object.entries(properties).map(([name, schema]) => ({ name, in: 'query', required: false, schema }));
const limit = (value: number) => ({ ...integer(1, 100), default: value });
const cursor = { ...integer(0, 100000), default: 0 };
const json = (schema: Schema) => ({ 'application/json': { schema } });
const response = (schema: Schema, description = 'Successful result. Financial state is authoritative only when confirmed on Stellar Testnet.') => ({ description, content: json(schema) });
const readSecurity = [{ bearerSession: [] }, { browserSession: [] }];
const writeSecurity = [{ bearerSession: [] }, { browserSession: [], csrf: [] }];
const authDescription = 'Cookie mutations require X-CSRF-Token; CLI bearer sessions do not. An Origin header, when present, must be allowlisted. Authentication never authorizes the API to sign a financial transaction.';

const schemas: Record<string, Schema> = {
  Decimal: decimal, Id: id, Address: address, Hash: hash, Bytes32: bytes,
  Error: object({ error: object({ code: str, message: str, requestId: str }), issues: array(object({ path: array({ anyOf: [str, integer()] }), message: str })) }, ['error']),
  Manifest: z.toJSONSchema(ManifestSchema),
  AgentObjective: { ...z.toJSONSchema(AgentObjective), description: 'Server additionally enforces u64/atomic bounds, canonical BN254 scopeTag, strictly increasing allowedServiceIds, matching template/type and current on-chain vault policy. JSON Schema alone does not express these cross-field checks.' },
  Scope: object({ version: literal(1), template: enumeration(1, 2), unit: enumeration('units', 'USD cents'), sku: plain(80), period: plain(80), slots: { ...array(plain(64)), minItems: 16, maxItems: 16 } }, ['version', 'template', 'unit', 'slots']),
  ServiceMetadata: object({ title: plain(100, 3), description: plain(2000), scope: ref('Scope'), scopeHash: hash, provenance: literal('PROVIDER_SELF_ATTESTED_SYNTHETIC') }),
  ProviderMetadata: object({ title: plain(100, 3), description: plain(2000, 1), kind: literal('provider'), version: literal(1), address, provenance: literal('PROVIDER_SELF_ATTESTED') }),
  SnapshotParams: object({ observed_at: decimal, provenance_hash: bytes, root: bytes, version: decimal }),
  Snapshot: object({ data: ref('SnapshotParams'), registered_at: decimal, service_id: decimal }),
  ServiceParams: object({ max_age: decimal, metadata_hash: bytes, price: decimal, scope_hash: bytes, template_id: integer(), thresholds: array(decimal), timeout: decimal }),
  Service: object({ active: bool, id: decimal, latest: decimal, provider: address, scope_tag: bytes, terms: ref('ServiceParams'), metadata: nullable(ref('ServiceMetadata')), snapshot: nullable(ref('Snapshot')) }, ['active', 'id', 'latest', 'provider', 'scope_tag', 'terms']),
  Provider: object({ active: bool, address, created_at: decimal, metadata_hash: bytes, metadata: nullable(ref('ProviderMetadata')), serviceCount: decimal, activeServiceCount: decimal }, ['active', 'address', 'created_at', 'metadata_hash']),
  Funding: { oneOf: [object({ tag: literal('Direct'), values: { type: 'array', prefixItems: [address], minItems: 1, maxItems: 1 } }), object({ tag: literal('Vault'), values: { type: 'array', prefixItems: [decimal, address, address], minItems: 3, maxItems: 3 } })] },
  JobTerms: object({ asset: str, buyer: address, circuit_version: integer(), created_at: decimal, expires_at: decimal, fee: decimal, funding: ref('Funding'), id: decimal, payout: decimal, price: decimal, provider: address, scope_tag: bytes, service_id: decimal, snapshot: ref('Snapshot'), template_id: integer(), threshold: decimal, treasury: address, verifier: str }),
  Job: object({ answer: nullable(bool), context: bytes, job_tag: nullable(bytes), proof_digest: nullable(bytes), status: enumeration(1, 2, 3), terminal_at: nullable(decimal), terms: ref('JobTerms'), metadata: { type: 'null' } }, ['answer', 'context', 'job_tag', 'proof_digest', 'status', 'terminal_at', 'terms']),
  Vault: object({ agent: address, allowed: array(decimal), available: decimal, expires_at: decimal, gross_cap: decimal, gross_reserved_ever: decimal, id: decimal, owner: address, pending: decimal, per_job_max: decimal, revoked: bool, metadata: { type: 'null' } }, ['agent', 'allowed', 'available', 'expires_at', 'gross_cap', 'gross_reserved_ever', 'id', 'owner', 'pending', 'per_job_max', 'revoked']),
  Accounting: object({ available: decimal, pending: decimal }),
  Quote: object({ price: decimal, root: bytes, scope_tag: bytes, service_id: decimal, snapshot_version: decimal, template_id: integer(), threshold: decimal, valid_until: decimal, expiresAt: decimal, fee: decimal, payout: decimal, asOfLedger: integer() }),
  Event: object({ id: str, tx_hash: hash, ledger: decimal, data: object({}, [], true), deployment_id: hash, created_at: date, unread: bool }, ['tx_hash', 'ledger', 'data']),
  TraceEvent: object({ stage: enumeration('POLICY_VALIDATED', 'SERVICE_SELECTED', 'SUBMITTED', 'FUNDED', 'TRANSACTION_FAILED', 'PENDING_RECONCILE_REQUIRED', 'ANSWER_CONFIRMED', 'REFUNDED', 'WAIT_TIMEOUT', 'WAIT_UNRESOLVED', 'RECOMMENDATION'), serviceId: id, threshold: id, hash, jobId: id, answer: nullable(bool) }, ['stage']),
  AgentRun: object({ id: uuid, vault_id: id, state: enumeration('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'STOPPED', 'NEEDS_RECONCILIATION'), objective: object({}, [], true), trace: array(ref('TraceEvent')), stop_requested: bool, created_at: date, updated_at: date }, ['id', 'vault_id', 'state', 'objective', 'trace', 'stop_requested']),
  MetadataResult: object({ hash, canonical: str }),
};
const paths: Record<string, Record<string, any>> = {};
function operation(method: string, path: string, summary: string, result: Schema, options: { body?: Schema; parameters?: any[]; auth?: 'read' | 'write' | 'operator'; description?: string; media?: string } = {}) {
  const parameters = [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({ name, in: 'path', required: true, schema: name === 'address' ? address : name === 'hash' ? hash : path.startsWith('/v1/agent-runs/') ? uuid : id }));
  const security = options.auth === 'read' ? readSecurity : options.auth === 'write' ? writeSecurity : options.auth === 'operator' ? [{ operatorToken: [] }] : [];
  paths[path] ??= {};
  paths[path][method] = {
    operationId: `${method}_${path.replace(/[{}]/g, '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_/, '')}`,
    summary, description: [options.description, options.auth ? authDescription : null].filter(Boolean).join('\n\n'),
    tags: [path.startsWith('/internal') ? 'Operator' : path.split('/')[2] ?? 'Health'], security,
    parameters: [...parameters, ...(options.parameters ?? [])],
    ...(options.body ? { requestBody: { required: true, content: json(options.body) } } : {}),
    responses: {
      '200': options.media ? { description: summary, content: { [options.media]: { schema: result } } } : response(result),
      '400': response(ref('Error'), 'Malformed request, invalid fields or validation failure.'),
      ...(options.auth ? { '401': response(ref('Error'), 'Missing or expired session.'), '403': response(ref('Error'), 'Wrong owner/agent, rejected Origin or CSRF token.') } : {}),
      '404': response(ref('Error'), 'Requested record is absent or unavailable.'),
      '409': response(ref('Error'), 'Current state conflicts with the requested operation.'),
      '429': response(ref('Error'), 'Rate limit: 15 authentication attempts or 180 general requests per IP per minute.'),
      '503': response(ref('Error'), 'Dependency or network unavailable. Reconcile existing monetary intents before retrying.'),
    },
  };
}
operation('get', '/healthz', 'Process liveness', object({ status: literal('ok'), network: literal('testnet') }));
const readiness = object({ ready: bool, network: literal('testnet'), indexLagLedgers: { type: 'integer' }, asOfLedger: integer(), indexStale: bool, coverageGap: bool });
operation('get', '/readyz', 'Database, deployment and index readiness', readiness);
paths['/readyz'].get.responses['503'] = response({ anyOf: [readiness, ref('Error')] }, 'Unready index or dependency failure.');
operation('get', '/v1/config', 'Pinned Testnet deployment manifest', ref('Manifest'));
operation('get', '/openapi.json', 'OpenAPI 3.1 description', { type: 'object', required: ['openapi', 'info', 'paths'], properties: { openapi: literal('3.1.1'), info: object({}, [], true), paths: object({}, [], true) }, additionalProperties: true });
operation('post', '/v1/auth/challenge', 'Create a five-minute single-use wallet challenge', object({ nonce: hash, message: str, expiresAt: date, scheme: literal('SEP-53') }), { body: object({ address }), description: 'Signs a message, not a transaction. Origin is checked when present.' });
operation('post', '/v1/auth/verify', 'Verify wallet message and issue an eight-hour session', object({ address, csrfToken: hash, token: hash }, ['address', 'csrfToken']), { body: object({ nonce: hash, signature: text(128), address, client: { ...enumeration('browser', 'cli'), default: 'browser' } }, ['nonce', 'signature', 'address']), description: 'signature is base64 Ed25519 (64 decoded bytes). Browser mode sets an HttpOnly SameSite=Strict cookie; CLI mode returns token. Never log the token or CSRF token.' });
operation('get', '/v1/auth/session', 'Current authenticated address', object({ address }), { auth: 'read' });
operation('post', '/v1/auth/logout', 'Delete the current API session', object({ loggedOut: literal(true) }), { auth: 'write' });
operation('get', '/v1/wallets/{address}/status', 'Read Testnet balances and official USDC trustline', object({ address, exists: bool, hasTrustline: bool, balances: array(object({}, [], true)), usdcBalance: { type: 'string', pattern: '^[0-9]+(?:\\.[0-9]{1,7})?$' }, sequence: decimal, subentryCount: integer(), reserve: nullable(object({ asOfLedger: integer(), baseReserveStroops: decimal, feeStroops: decimal, currentMinimumStroops: decimal, spendableStroops: decimal, requiredStroops: decimal, shortfallStroops: decimal, canCreateTrustline: bool })) }, ['address', 'exists', 'hasTrustline', 'balances', 'usdcBalance', 'reserve']), { description: 'balances are Horizon asset balance objects. usdcBalance is a decimal token amount, unlike atomic money fields. reserve is null for absent accounts or an existing trustline.' });
operation('get', '/v1/funding/usdc', 'Official Circle Testnet faucet guidance', object({ network: literal('testnet'), issuer: address, url: { type: 'string', format: 'uri' }, instructions: str }));
operation('post', '/v1/funding/xlm', 'Request Friendbot XLM for an absent Testnet account', object({ status: enumeration('ALREADY_FUNDED', 'FUNDED_XLM'), address }, ['status']), { body: object({ address }), description: 'Creates/funds a public Testnet account. Does not provide USDC. Origin checked when present.' });
const listQuery = { limit: limit(24), cursor, search: text(100), provider: text(56), buyer: text(56), owner: text(56), agent: text(56), status: enumeration('1', '2', '3'), template: enumeration('1', '2'), sort: { ...enumeration('newest', 'price'), default: 'newest' }, active: enumeration('true', 'false') };
for (const [route, name] of [['services', 'Service'], ['jobs', 'Job'], ['vaults', 'Vault'], ['providers', 'Provider']]) {
  operation('get', `/v1/${route}`, `Paginated indexed ${route}`, page(ref(name)), { parameters: query({ ...listQuery, ...(route === 'services' ? { maxPriceAtomic: { type: 'string', pattern: '^(0|[1-9][0-9]{0,17})$' }, freshness: enumeration('fresh', 'stale') } : {}), ...(route === 'jobs' ? { funding: enumeration('Direct', 'Vault') } : {}) }), description: 'Strict query fields. Offset cursor; use nextCursor. Concurrent insertions can shift pages. Filters operate on the indexed model and may return no matches for fields absent from that object type. Provider activeServiceCount describes service flags, not freshness or availability.' });
}
operation('get', '/v1/services/{id}', 'Service with latest snapshot and metadata', envelope(ref('Service')));
operation('get', '/v1/services/{id}/snapshots', 'Snapshot history by exclusive version cursor', envelope(array(ref('Snapshot')), { nextBeforeVersion: nullable(id) }), { parameters: query({ limit: limit(24), beforeVersion: id }) });
const quoteBody = object({ serviceId: id, threshold: id });
operation('post', '/v1/quotes', 'Read an authoritative quote without signing', object({ data: ref('Quote'), deploymentId: hash, source: literal('AUTHORITATIVE_RPC') }), { body: quoteBody });
for (const [route, name] of [['jobs', 'Job'], ['vaults', 'Vault']]) operation('get', `/v1/${route}/{id}`, `Authoritative ${name.toLowerCase()} state`, envelope(ref(name), { source: literal('AUTHORITATIVE_RPC') }));
operation('get', '/v1/providers/{address}', 'Provider state and hash-bound public profile', envelope(ref('Provider')));
operation('get', '/v1/providers/{address}/presence', 'Provider-reported heartbeat', object({ address, online: bool, lastSeen: nullable(date), source: literal('PROVIDER_REPORTED') }));
operation('get', '/v1/jobs/{id}/telemetry', 'Optional provider-reported progress', object({ jobId: id, source: literal('PROVIDER_REPORTED'), stage: nullable(str), provider: nullable(address), txHash: nullable(hash), updatedAt: nullable(date), fresh: bool }), { description: 'Fresh for 90 seconds; neither reported stage nor heartbeat confirms proof verification or settlement.' });
operation('get', '/v1/jobs/{id}/events', 'Bounded server-sent indexed job events', str, { media: 'text/event-stream', description: 'SSE events chain or degraded, approximately every five seconds, ending after ten sends. chain data contains source INDEXED_CHAIN and nullable job data. Reconnect after stream close; index lag is possible.' });
operation('get', '/v1/jobs/{id}/receipt', 'Terminal receipt with indexed transaction references', envelope(object({ deployment: bool, chainTerminal: bool, proofVerifiedOnChain: bool, publicBundleVerified: nullable(bool), job: ref('Job'), limitations: array(str), transactions: array(ref('Event')), network: literal('testnet'), asset: object({}, [], true), circuit: str, vkHash: hash })), { description: '409 for a nonterminal job. This endpoint does not supply a proof to verifyReceipt, so publicBundleVerified is null. Fetch the public proof and independently verify it through the SDK.' });
operation('get', '/v1/jobs/{id}/proof', 'Indexed public proof bundle', envelope(object({ deployment_id: hash, job_id: id, digest: hash, bundle: object({ proofHex: { type: 'string', pattern: '^[a-f0-9]{512}$' }, signalsHex: { ...array(hash), minItems: 8, maxItems: 8 }, publicSignals: { ...array(decimal), minItems: 8, maxItems: 8 }, vkHash: hash }, ['proofHex', 'signalsHex', 'vkHash']), tx_hash: hash })), { description: 'Only public proof bytes/signals; never private witness or records. 404 until the bundle is indexed.' });
const payoutDays = array(object({ day: { type: 'string', format: 'date' }, payout_atomic: decimal }));
const totals = { pending_jobs: decimal, settled_jobs: decimal, gross_settled_atomic: decimal, net_earned_atomic: decimal };
operation('get', '/v1/providers/{address}/stats', 'Indexed provider totals and seven payout creation-days', envelope(object({ ...totals, active_services: decimal, payoutDays })));
operation('get', '/v1/providers/{address}/earnings', 'Filtered indexed earnings', envelope(object({ ...totals, refunded_jobs: decimal, protocol_fee_atomic: decimal, serviceId: nullable(id), window: enumeration('all', '7d', '30d', '90d'), payoutDays, recentSettlements: array(ref('Job')), historyLimit: literal(100), chartDayLimit: literal(14) })), { parameters: query({ serviceId: id, window: { ...enumeration('all', '7d', '30d', '90d'), default: 'all' } }), description: 'Window/chart group by job creation time, not settlement time. Latest 100 settlements and 14 creation-days; totals cover the full filtered set.' });
operation('get', '/v1/providers/{address}/inbox', 'Owner-only funded job inbox', page(ref('Job')), { auth: 'read', parameters: query({ limit: limit(24), cursor }) });
operation('get', '/v1/explorer/events', 'Indexed public event history', page(ref('Event')), { parameters: query({ limit: limit(50), cursor: { ...integer(), default: 0 }, kind: { type: 'string', pattern: '^[a-z_]{1,40}$' }, search: text(100) }) });
operation('get', '/v1/explorer/stats', 'Indexed totals and authoritative protocol accounting', envelope(object({ services: decimal, settled: decimal, refunded: decimal, volume_atomic: decimal, accounting: ref('Accounting') })));
operation('post', '/v1/provider-metadata', 'Store immutable public provider profile metadata', ref('MetadataResult'), { auth: 'write', body: object({ title: plain(100, 3), description: plain(2000, 1) }), description: 'Trims title/description; session binds provider address. At most 8192 canonical UTF-8 bytes. A separate wallet-authorized contract transaction commits the returned hash.' });
operation('post', '/v1/metadata', 'Store immutable public service metadata', ref('MetadataResult'), { auth: 'write', body: ref('ServiceMetadata'), description: 'At most 8192 canonical UTF-8 bytes; verifies domain-separated scopeHash. Does not register a service or publish a snapshot.' });
operation('get', '/v1/metadata/{hash}', 'Read content-addressed public metadata', object({ hash, owner: address, canonical: str, data: { anyOf: [ref('ProviderMetadata'), ref('ServiceMetadata')] }, created_at: date }));
operation('post', '/v1/provider/heartbeat', 'Refresh session provider heartbeat', object({ source: literal('PROVIDER_REPORTED'), online: literal(true) }), { auth: 'write' });
operation('get', '/v1/transactions/{hash}', 'Reconcile an original Testnet transaction hash', object({ hash, status: enumeration('SUCCESS', 'FAILED', 'NOT_FOUND'), statusSource: enumeration('TESTNET_RPC', 'TESTNET_RPC_AND_HORIZON', 'TESTNET_HORIZON_TRANSACTION'), ledger: nullable(integer()), closedAtUtc: nullable(date), timeSource: nullable(literal('TESTNET_HORIZON_LEDGER')) }), { description: 'NOT_FOUND is not permission to create a replacement monetary intent. Status cannot establish whether an extension displayed or approved a transaction.' });
operation('post', '/v1/transactions/observe', 'Index an already confirmed protocol invocation', object({ hash, status: enumeration('SUCCESS', 'FAILED', 'NOT_FOUND'), ledger: integer(), indexed: bool }, ['hash', 'status']), { body: object({ hash }), description: 'Does not sign or submit transactions. Origin checked when present; only successful invocations of the pinned protocol can trigger indexing.' });
const preferences = { display_name: text(64), bio: text(280), reduced_motion: bool, compact_tables: bool };
operation('get', '/v1/me', 'Current wallet profile and preferences', object({ address, ...preferences, notifications_seen_at: date, notifications_seen_ledger: { anyOf: [integer(), decimal] }, notifications_seen_event_id: nullable(str), deployment_id: hash, updated_at: date }, ['address', ...Object.keys(preferences), 'notifications_seen_at', 'notifications_seen_ledger', 'notifications_seen_event_id'] ), { auth: 'read' });
operation('patch', '/v1/me', 'Save all editable profile preferences', object({ saved: literal(true) }), { auth: 'write', body: object(preferences), description: 'All four fields required. Text is trimmed; this is a wallet label, not a verified identity.' });
operation('get', '/v1/me/notifications', 'Session-owned chain notifications', object({ data: array(ref('Event')), readThroughLedger: integer(), readThroughEventId: nullable(str), hasUnread: bool, hasMore: bool, nextCursor: nullable(str), source: literal('INDEXED_CHAIN') }), { auth: 'read', parameters: query({ limit: limit(20), cursor: { ...text(512), description: 'Opaque base64url cursor from nextCursor, encoding [ledger,eventId].' } }) });
operation('post', '/v1/me/notifications/read', 'Mark current notifications read monotonically', object({ read: literal(true), readThroughLedger: integer(), readThroughEventId: nullable(str) }), { auth: 'write' });
const snapshot = object({ vault: ref('Vault'), accounting: ref('Accounting'), counters: object({ jobs: decimal, services: decimal, vaults: decimal }), providerUsdcAtomic: decimal });
operation('post', '/v1/vaults/{id}/policy-probe', 'Simulate a disallowed service without signing or broadcasting', object({ source: literal('TESTNET_RPC_SIMULATION'), submitted: literal(false), transactionHash: { type: 'null' }, vaultId: id, serviceId: id, threshold: id, contractError: literal('ServiceDenied'), contractErrorCode: literal(16), rawRejection: str, unchanged: literal(true), provider: address, before: snapshot, after: snapshot, asOfLedger: integer() }), { auth: 'write', body: quoteBody, description: 'Owner-only; requires an active vault and a service outside its allowlist. Concurrent state changes or a different rejection return 409.' });
operation('get', '/v1/vaults/{id}/agent-runs', 'Owner-only agent run history', object({ data: array(ref('AgentRun')), nextCursor: nullable(integer()), source: literal('AGENT_REPORTED_AND_OWNER_REQUESTED') }), { auth: 'read', parameters: query({ limit: limit(20), cursor }) });
operation('post', '/v1/vaults/{id}/agent-runs', 'Queue a validated objective for a local delegated agent', object({ id: uuid, vaultId: id, objective: ref('AgentObjective'), state: literal('QUEUED'), source: literal('OWNER_REQUESTED'), runnerCommand: str }), { auth: 'write', body: object({ objective: ref('AgentObjective') }), description: 'Owner-only, one active run per vault. Validates on-chain policy and available quotes. Requires the agent listener on its key-holding device; API does not purchase.' });
operation('post', '/v1/agent-runs/{id}/stop', 'Owner requests stop', object({ id: uuid, state: str, stopRequested: bool }), { auth: 'write', description: 'A stop request cannot undo a funded transaction or bypass reconciliation.' });
operation('post', '/v1/agent-runs/{id}/resume', 'Owner requeues the same recoverable run ID', object({ id: uuid, state: literal('QUEUED'), source: literal('OWNER_REQUESTED_SAME_RUN_ID') }), { auth: 'write', description: 'Only NEEDS_RECONCILIATION or RUNNING stale over 30 minutes. The listener reconciles the original transaction intent.' });
operation('post', '/v1/agent-runs/claim', 'Delegated agent claims one queued run', object({ run: nullable(ref('AgentRun')), source: literal('OWNER_REQUESTED') }), { auth: 'write', body: object({ vaultId: id }) });
operation('get', '/v1/agent-runs/{id}/control', 'Delegated agent reads owner stop request', object({ id: uuid, stopRequested: bool, state: str }), { auth: 'read' });
operation('post', '/v1/agent-runs/{id}/report', 'Delegated agent appends a trace and reports state', object({ id: uuid, state: str, traceLength: integer(), stopRequested: bool, source: literal('AGENT_REPORTED') }), { auth: 'write', body: object({ state: enumeration('RUNNING', 'COMPLETED', 'FAILED', 'STOPPED', 'NEEDS_RECONCILIATION'), trace: { ...array(ref('TraceEvent')), maxItems: 40 }, errorCode: enumeration('AGENT_POLICY_DENIED', 'AGENT_OBJECTIVE_INVALID', 'AGENT_TIME_LIMIT', 'NO_POLICY_COMPLIANT_SERVICE', 'PENDING_RECONCILE_REQUIRED', 'RUNNER_EXITED', 'RUN_STOPPED') }, ['state', 'trace']), description: 'Append-only trace, compare-and-swap update. COMPLETED is checked against actual job terms and funding transaction. Submitted unresolved money cannot be reported stopped/failed without reconciliation.' });
operation('post', '/internal/index', 'Operator-only bounded index update', { oneOf: [object({ status: literal('INDEXER_ALREADY_RUNNING') }), object({ objects: integer(), events: integer(), ledger: integer(), latestLedger: integer(), cursor: str, backlog: bool, coverageGap: bool })] }, { auth: 'operator', description: 'CRON_SECRET bearer token, separate from wallet sessions. Acquires a four-minute lease; may return INDEXER_ALREADY_RUNNING. Returns the indexer batch result; no financial signing.' });

export const openapiDocument = {
  openapi: '3.1.1',
  info: { title: 'BlindSignal Testnet API', version: '0.1.0', description: 'Stellar Testnet only. Test assets have no monetary value. The API is an indexed read model and session coordinator; contracts own money/proof/policy authority. No private records, witnesses, salts or wallet secrets are accepted. Request bodies are limited to 16384 bytes. Some application-level and contract constraints cannot be represented by JSON Schema; operation descriptions identify these.' },
  servers: [{ url: 'https://blind-signal-api.vercel.app', description: 'Deployed Testnet API' }, { url: 'http://localhost:3042', description: 'Local API using the pinned Testnet deployment' }],
  paths,
  components: { schemas, securitySchemes: {
    bearerSession: { type: 'http', scheme: 'bearer', description: 'Eight-hour CLI session token returned by auth/verify with client=cli; not a wallet private key.' },
    browserSession: { type: 'apiKey', in: 'cookie', name: '__Host-blindsignal', description: 'HTTPS production session. Local HTTP uses blindsignal_dev instead.' },
    csrf: { type: 'apiKey', in: 'header', name: 'X-CSRF-Token', description: 'Required for cookie-authenticated mutations.' },
    operatorToken: { type: 'http', scheme: 'bearer', description: 'Operator CRON_SECRET; never a wallet session or public client token.' },
  } },
};

export function registerOpenApi(app: FastifyInstance) {
  const registered = new Set<string>();
  app.addHook('onRoute', route => {
    for (const method of [route.method].flat()) if (method !== 'HEAD' && method !== 'OPTIONS') registered.add(`${method.toLowerCase()} ${route.url.replace(/:([a-zA-Z]+)/g, '{$1}')}`);
  });
  app.get('/openapi.json', (_req, reply) => reply.header('Cache-Control', 'public, max-age=300').send(openapiDocument));
  app.addHook('onReady', async () => {
    const documented = new Set(Object.entries(paths).flatMap(([path, methods]) => Object.keys(methods).map(method => `${method} ${path}`)));
    const difference = [...registered].filter(key => !documented.has(key)).concat([...documented].filter(key => !registered.has(key)));
    if (difference.length) throw new Error(`OPENAPI_ROUTE_COVERAGE_MISMATCH: ${difference.join(', ')}`);
  });
}
