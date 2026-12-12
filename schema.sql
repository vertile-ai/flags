CREATE SCHEMA IF NOT EXISTS vertile_flags;

CREATE TABLE vertile_flags.flag_set (
  id text PRIMARY KEY,
  key_hash text NOT NULL UNIQUE
);

CREATE TABLE vertile_flags.flag (
  set_id text NOT NULL REFERENCES vertile_flags.flag_set(id),
  key text NOT NULL,
  enabled boolean NOT NULL,
  PRIMARY KEY (set_id, key)
);

CREATE TABLE vertile_flags.console_session (
  token_hash text PRIMARY KEY,
  expires_at timestamptz NOT NULL
);
