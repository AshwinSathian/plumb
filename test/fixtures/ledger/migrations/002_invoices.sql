CREATE TABLE invoices (
  id BIGSERIAL PRIMARY KEY,
  org_id BIGINT NOT NULL,
  account_id BIGINT NOT NULL,
  amount_cents BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  email TEXT NOT NULL,
  view_count INTEGER NOT NULL DEFAULT 0,
  idempotency_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, idempotency_key)
);

-- transfers is large in production: build the index without blocking writes, and add the foreign key
-- unvalidated first so the check does not hold a lock while it scans.
CREATE INDEX CONCURRENTLY transfers_org_created_idx ON transfers (org_id, created_at);
ALTER TABLE invoices ADD CONSTRAINT invoices_account_fk FOREIGN KEY (account_id) REFERENCES accounts(id) NOT VALID;
ALTER TABLE invoices VALIDATE CONSTRAINT invoices_account_fk;
