CREATE TABLE ai_routine_proposals(
 id TEXT PRIMARY KEY,
 customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
 staff_id TEXT NOT NULL REFERENCES staff(id),
 ai_request_id TEXT NOT NULL UNIQUE REFERENCES ai_requests(id),
 request_json TEXT NOT NULL,
 context_hash TEXT NOT NULL,
 result_json TEXT,
 model TEXT,
 status TEXT NOT NULL CHECK(status IN ('processing','needs_review','clarification','referral','failed','uncertain','invalidated')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ai_routine_customer_staff ON ai_routine_proposals(customer_id,staff_id);
