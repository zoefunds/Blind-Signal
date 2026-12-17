ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
CREATE UNIQUE INDEX IF NOT EXISTS agent_runs_one_active_per_vault
ON agent_runs(deployment_id,vault_id)
WHERE state IN ('QUEUED','RUNNING','NEEDS_RECONCILIATION');
