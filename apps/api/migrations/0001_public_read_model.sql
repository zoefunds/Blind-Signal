CREATE TABLE IF NOT EXISTS deployments (
  id text PRIMARY KEY, manifest jsonb NOT NULL, active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS chain_objects (
  deployment_id text NOT NULL REFERENCES deployments(id), kind text NOT NULL,
  id text NOT NULL, data jsonb NOT NULL, ledger bigint NOT NULL, indexed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(deployment_id,kind,id), CHECK(kind IN ('service','snapshot','job','vault','provider','accounting'))
);
CREATE INDEX IF NOT EXISTS chain_objects_buyer ON chain_objects((data->'terms'->>'buyer')) WHERE kind='job';
CREATE INDEX IF NOT EXISTS chain_objects_provider ON chain_objects((data->>'provider')) WHERE kind='service';
CREATE TABLE IF NOT EXISTS chain_events (
  deployment_id text NOT NULL REFERENCES deployments(id), id text NOT NULL, tx_hash text NOT NULL,
  ledger bigint NOT NULL, data jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(deployment_id,id)
);
CREATE INDEX IF NOT EXISTS chain_events_ledger ON chain_events(deployment_id,ledger DESC);
CREATE TABLE IF NOT EXISTS indexer_cursors (
  deployment_id text PRIMARY KEY REFERENCES deployments(id), cursor text,
  ledger bigint NOT NULL, coverage_gap boolean NOT NULL DEFAULT false, heartbeat timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public_metadata (
  hash text PRIMARY KEY, owner text NOT NULL, canonical text NOT NULL, data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), CHECK(octet_length(canonical)<=8192)
);
CREATE TABLE IF NOT EXISTS wallet_challenges (
  nonce_hash text PRIMARY KEY, address text NOT NULL, deployment_id text NOT NULL,
  domain text NOT NULL, issued_at timestamptz NOT NULL, expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY, address text NOT NULL, deployment_id text NOT NULL,
  csrf_hash text NOT NULL, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS rate_buckets (key text PRIMARY KEY, bucket bigint NOT NULL, hits integer NOT NULL);
CREATE TABLE IF NOT EXISTS proof_bundles (
  deployment_id text NOT NULL REFERENCES deployments(id), job_id text NOT NULL,
  digest text NOT NULL, bundle jsonb NOT NULL, tx_hash text NOT NULL,
  PRIMARY KEY(deployment_id,job_id)
);
CREATE TABLE IF NOT EXISTS transactions (
  deployment_id text NOT NULL REFERENCES deployments(id), hash text NOT NULL, status text NOT NULL,
  ledger bigint, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(deployment_id,hash)
);
CREATE TABLE IF NOT EXISTS provider_presence (
  deployment_id text NOT NULL, address text NOT NULL, last_seen timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(deployment_id,address)
);
CREATE TABLE IF NOT EXISTS worker_leases (
  deployment_id text NOT NULL, operation text NOT NULL, worker text NOT NULL,
  expires_at timestamptz NOT NULL, attempts integer NOT NULL DEFAULT 1, PRIMARY KEY(deployment_id,operation)
);
CREATE TABLE IF NOT EXISTS agent_runs (
  id text PRIMARY KEY, deployment_id text NOT NULL, owner text NOT NULL, vault_id text NOT NULL,
  state text NOT NULL, objective jsonb NOT NULL, trace jsonb NOT NULL DEFAULT '[]',
  stop_requested boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
