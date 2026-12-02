CREATE TABLE auth_credentials (
 staff_id TEXT PRIMARY KEY REFERENCES staff(id),
 username TEXT NOT NULL UNIQUE,
 password_hash TEXT NOT NULL,
 password_salt TEXT NOT NULL,
 algorithm TEXT NOT NULL CHECK(algorithm='scrypt-v1'),
 recovery_hash TEXT,
 revision INTEGER NOT NULL DEFAULT 1 CHECK(typeof(revision)='integer' AND revision>0),
 write_nonce TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE auth_setup_claim (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 claim_id TEXT NOT NULL UNIQUE,
 consumed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE auth_rate_limits (
 bucket_key TEXT NOT NULL,
 bucket INTEGER NOT NULL,
 attempts INTEGER NOT NULL CHECK(attempts>0),
 expires_at INTEGER NOT NULL,
 PRIMARY KEY(bucket_key,bucket)
);
CREATE INDEX auth_rate_expiry ON auth_rate_limits(expires_at);
ALTER TABLE sessions ADD COLUMN started_at INTEGER;
