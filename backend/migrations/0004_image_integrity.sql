ALTER TABLE product_images ADD COLUMN content_hash TEXT;
ALTER TABLE product_images ADD COLUMN deletion_pending INTEGER NOT NULL DEFAULT 0 CHECK(deletion_pending IN (0,1));
CREATE UNIQUE INDEX product_image_hash ON product_images(product_id,content_hash) WHERE content_hash IS NOT NULL;
