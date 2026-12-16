CREATE TABLE IF NOT EXISTS provider_job_telemetry (
  deployment_id text NOT NULL,
  job_id text NOT NULL,
  provider text NOT NULL,
  stage text NOT NULL CHECK (stage IN (
    'PROVING_LOCAL',
    'PROOF_VERIFIED_LOCAL',
    'SETTLEMENT_SUBMITTED',
    'SETTLEMENT_UNRESOLVED',
    'SETTLEMENT_CONFIRMED',
    'SETTLEMENT_FAILED',
    'PROVIDER_ERROR'
  )),
  tx_hash text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (deployment_id, job_id)
);
