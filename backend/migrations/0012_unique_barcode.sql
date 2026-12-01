CREATE UNIQUE INDEX product_barcode_unique ON products(barcode) WHERE barcode IS NOT NULL;
