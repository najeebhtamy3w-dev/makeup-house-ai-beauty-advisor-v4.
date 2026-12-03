CREATE TABLE customer_memory (
 customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
 staff_id TEXT NOT NULL REFERENCES staff(id),
 memory_key TEXT NOT NULL CHECK(memory_key IN ('skin_type','hair_type','scalp_characteristics','goals','reported_sensitivities','current_products','preferences','reported_reactions','user_reported_note')),
 value TEXT NOT NULL CHECK(length(value)<=500),
 state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','deleted')),
 source TEXT NOT NULL DEFAULT 'user_reported' CHECK(source='user_reported'),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(typeof(revision)='integer' AND revision>0),
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(customer_id,staff_id,memory_key),
 CHECK((state='active' AND length(trim(value))>0) OR (state='deleted' AND value=''))
);
CREATE INDEX customer_memory_scope ON customer_memory(customer_id,staff_id,state);
