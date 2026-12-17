CREATE TABLE IF NOT EXISTS provider_snapshot_submissions (
  deployment_id text NOT NULL,
  service_id text NOT NULL,
  snapshot_version text NOT NULL,
  root text NOT NULL,
  tx_hash text NOT NULL,
  status text NOT NULL CHECK (status IN ('SUBMITTED','CONFIRMED','FAILED')),
  attempts integer NOT NULL DEFAULT 1 CHECK (attempts BETWEEN 1 AND 3),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (deployment_id,service_id,snapshot_version)
);
