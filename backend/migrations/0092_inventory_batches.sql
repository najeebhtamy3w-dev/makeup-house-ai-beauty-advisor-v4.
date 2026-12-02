CREATE TABLE inventory_batches (
 id TEXT PRIMARY KEY,
 product_id TEXT NOT NULL REFERENCES products(id),
 label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 80),
 quantity INTEGER NOT NULL CHECK(typeof(quantity)='integer' AND quantity BETWEEN 0 AND 1000000),
 expires_on TEXT CHECK(expires_on IS NULL OR (typeof(expires_on)='text' AND length(expires_on)=10 AND expires_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date(expires_on,'+0 days') IS expires_on)),
 product_revision INTEGER NOT NULL CHECK(product_revision>0),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 updated_by TEXT NOT NULL REFERENCES staff(id),
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(product_id,label)
);
CREATE INDEX inventory_batches_product ON inventory_batches(product_id);
