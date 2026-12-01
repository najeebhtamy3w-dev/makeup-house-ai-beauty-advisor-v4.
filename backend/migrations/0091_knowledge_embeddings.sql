CREATE TABLE knowledge_embeddings (cache_key TEXT PRIMARY KEY, model TEXT NOT NULL, vector_json TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
