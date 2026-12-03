CREATE TABLE vision_proposals(
 id TEXT PRIMARY KEY,
 product_id TEXT NOT NULL REFERENCES products(id),
 product_revision INTEGER NOT NULL,
 staff_id TEXT NOT NULL REFERENCES staff(id),
 ai_request_id TEXT NOT NULL UNIQUE REFERENCES ai_requests(id),
 images_json TEXT NOT NULL,
 extraction_json TEXT,
 model TEXT,
 status TEXT NOT NULL CHECK(status IN ('processing','needs_human_review','confirmed','failed','uncertain')),
 confirm_json TEXT,
 confirm_token TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 confirmed_at TEXT
);
CREATE INDEX vision_product_staff ON vision_proposals(product_id,staff_id);
