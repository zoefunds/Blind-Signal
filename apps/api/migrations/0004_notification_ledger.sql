ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS notifications_seen_ledger bigint NOT NULL DEFAULT 0;
