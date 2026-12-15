CREATE TABLE IF NOT EXISTS user_preferences (
 deployment_id text NOT NULL, address text NOT NULL,
 display_name text NOT NULL DEFAULT '', bio text NOT NULL DEFAULT '',
 reduced_motion boolean NOT NULL DEFAULT false, compact_tables boolean NOT NULL DEFAULT false,
 notifications_seen_at timestamptz NOT NULL DEFAULT '1970-01-01', updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(deployment_id,address)
);
