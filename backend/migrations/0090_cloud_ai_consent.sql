ALTER TABLE customers ADD COLUMN cloud_ai_consent INTEGER NOT NULL DEFAULT 0 CHECK (cloud_ai_consent IN (0,1));
ALTER TABLE customers ADD COLUMN cloud_ai_consent_at TEXT;
