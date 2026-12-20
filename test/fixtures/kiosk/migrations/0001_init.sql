CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  stall TEXT NOT NULL,
  email TEXT NOT NULL,
  total_cents INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);

CREATE TABLE order_items (
  order_id INTEGER NOT NULL REFERENCES orders(id),
  sku TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  price_cents INTEGER NOT NULL
);
CREATE INDEX order_items_order_idx ON order_items (order_id);
