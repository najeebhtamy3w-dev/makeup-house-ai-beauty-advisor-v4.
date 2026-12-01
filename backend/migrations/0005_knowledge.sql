CREATE TABLE product_evidence (
 id TEXT PRIMARY KEY,
 product_id TEXT NOT NULL REFERENCES products(id),
 product_revision INTEGER NOT NULL,
 source_url TEXT NOT NULL,
 claim TEXT NOT NULL,
 evidence_type TEXT NOT NULL CHECK(evidence_type IN ('manufacturer','regulatory','peer_reviewed','label')),
 review_status TEXT NOT NULL DEFAULT 'draft' CHECK(review_status IN ('draft','verified','rejected','retracted')),
 reviewed_by TEXT REFERENCES staff(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX evidence_product_revision ON product_evidence(product_id,product_revision,review_status);
