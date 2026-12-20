-- D1 enforces foreign keys and ignores PRAGMA foreign_keys inside a migration; defer them instead
-- while rebuilding a referenced table.
PRAGMA defer_foreign_keys = on;
CREATE TABLE orders_new (
  id INTEGER PRIMARY KEY,
  stall TEXT NOT NULL CHECK (length(stall) <= 20),
  email TEXT NOT NULL,
  total_cents INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
INSERT INTO orders_new SELECT * FROM orders;
DROP TABLE orders;
ALTER TABLE orders_new RENAME TO orders;
PRAGMA defer_foreign_keys = off;
