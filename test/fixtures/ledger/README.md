# ledger

Accounts, transfers and invoices for small teams. `node src/server.js` serves on port 8080 with a local SQLite file; set `DATABASE_URL` to use Postgres instead.

The Postgres schema lives in `migrations/`. The API is described in `openapi.yaml`.
