-- transfers is large in production: build the index without blocking writes. CONCURRENTLY cannot run
-- inside a transaction block, so this statement is alone in its file.
CREATE INDEX CONCURRENTLY transfers_org_created_idx ON transfers (org_id, created_at);
