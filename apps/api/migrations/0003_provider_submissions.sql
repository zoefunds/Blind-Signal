CREATE TABLE IF NOT EXISTS provider_submissions (
  deployment_id text NOT NULL,
  job_id text NOT NULL,
  tx_hash text NOT NULL,
  status text NOT NULL CHECK (status IN ('SUBMITTED','CONFIRMED','FAILED')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (deployment_id,job_id)
);
