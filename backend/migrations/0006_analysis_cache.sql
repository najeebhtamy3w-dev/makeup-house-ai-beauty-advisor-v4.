CREATE TABLE product_analysis (
 product_id TEXT NOT NULL REFERENCES products(id),
 product_revision INTEGER NOT NULL,
 evidence_hash TEXT NOT NULL,
 policy_version TEXT NOT NULL,
 analysis_json TEXT NOT NULL,
 review_status TEXT NOT NULL DEFAULT 'draft' CHECK(review_status IN ('draft','verified','rejected')),
 reviewed_by TEXT REFERENCES staff(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(product_id,product_revision,evidence_hash,policy_version)
);
