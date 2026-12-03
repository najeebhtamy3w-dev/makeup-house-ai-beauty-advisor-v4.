-- Existing catalog-only proposals stay unbound. New scoped proposals cannot
-- become reusable catalog-wide if their consultation is deleted.
ALTER TABLE vision_proposals ADD COLUMN consultation_id TEXT REFERENCES consultations(id) ON DELETE CASCADE;
CREATE INDEX vision_consultation_scope ON vision_proposals(consultation_id,staff_id,id);

-- Newly scoped assets cannot be used by another session or the unbound route.
-- Keep a non-reusable tombstone when a parent consultation is erased.
CREATE TABLE vision_session_images(
 image_id TEXT PRIMARY KEY REFERENCES product_images(id) ON DELETE CASCADE,
 consultation_id TEXT REFERENCES consultations(id) ON DELETE SET NULL
);
