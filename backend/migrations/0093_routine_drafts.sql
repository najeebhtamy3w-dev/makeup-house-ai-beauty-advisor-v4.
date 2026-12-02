ALTER TABLE routines ADD COLUMN revision INTEGER NOT NULL DEFAULT 1 CHECK(typeof(revision)='integer' AND revision>0);
ALTER TABLE routines ADD COLUMN origin TEXT NOT NULL DEFAULT 'legacy_unverified' CHECK(origin IN ('legacy_unverified','manual_draft'));
ALTER TABLE routines ADD COLUMN write_token TEXT;
ALTER TABLE routines ADD COLUMN updated_at TEXT;
UPDATE routines SET updated_at=created_at WHERE updated_at IS NULL;
CREATE INDEX routines_customer_staff ON routines(customer_id,staff_id);
