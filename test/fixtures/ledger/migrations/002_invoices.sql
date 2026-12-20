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

-- invoices is new, so the foreign key can be added and validated here; the transfers index is in 003.
ALTER TABLE invoices ADD CONSTRAINT invoices_account_fk FOREIGN KEY (account_id) REFERENCES accounts(id) NOT VALID;
ALTER TABLE invoices VALIDATE CONSTRAINT invoices_account_fk;
