# Data

Rules for how backend code reads, writes, migrates and deletes data in SQL databases, Cloudflare D1 and Durable Objects.

## Check then act

Code that reads a row, decides, then writes can race: two requests read the same state and both write. Guard the invariant with a unique constraint, one conditional statement, or a lock. ACIDRain (Warszawski & Bailis, SIGMOD 2017) studied 12 popular self-hosted eCommerce applications and found 22 vulnerabilities that let attackers corrupt inventory, overspend gift cards and steal inventory. Five came from the default weak isolation level. The other 17 came from logic not wrapped in a transaction.

In code: `const u = await db.select().from(users).where(eq(users.id, id)); if (u.balance >= x) await db.update(users).set({ balance: u.balance - x })` instead of `UPDATE users SET balance = balance - ? WHERE id = ? AND balance >= ?` with a check on rows changed.

Not a defect when: the code runs inside a Durable Object and only storage calls sit between read and write. Input gates block new events during storage operations. Awaiting `fetch()` or other non-storage I/O opens the gate and lets other requests interleave, so that case is still a defect.

Verified: 2026-12-20 https://blog.acolyer.org/2017/08/07/acidrain-concurrency-related-attacks-on-database-backed-web-applications/
Verified: 2026-12-20 https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/
Verified: 2026-12-20 https://developers.cloudflare.com/durable-objects/api/state/

## Constraints

Invariants the code relies on belong in the schema. The database raises an error on any write that violates a constraint, from any code path. Feral Concurrency Control (Bailis et al., SIGMOD 2015) studied 67 open source Rails applications. Validations and associations were 13.6 and 24.2 times more common than transactions. Rails uniqueness validations let concurrent inserts create duplicates, and feral association checks can leave dangling records. A unique constraint creates a unique B-tree index. A foreign key maintains referential integrity. A foreign key does not index the referencing columns on its own.

In code: `if (await User.findOne({ email })) throw ...; await User.create({ email })` with no unique index on `email`, or a `userId` column with no `REFERENCES`.

Not a defect when: the same rule is also declared in the schema (`UNIQUE`, `REFERENCES`, `NOT NULL`) and the app check only produces a friendlier error.

Verified: 2026-12-20 https://blog.acolyer.org/2015/09/04/feral-concurrency-control-an-empirical-investigation-of-modern-application-integrity/
Verified: 2026-12-20 https://www.postgresql.org/docs/current/ddl-constraints.html

## Transactions

Writes that must succeed together need one transaction or batch. In D1, `batch()` runs the statements in order in one SQLite transaction and commits them together. If a statement fails or the commit fails, none of the changes take effect. Do not put transaction control statements in a batch. An `UPDATE` that matches no rows still succeeds and does not roll the batch back, so check row counts yourself. Keep side effects such as email or HTTP calls out of the transaction: "Database writes roll back; emails don't." Run them after commit. An open transaction that sits idle can hold locks and blocks vacuum.

In code: `await env.DB.prepare(debit).run(); await env.DB.prepare(credit).run();` as two calls, or `await fetch(...)` inside `prisma.$transaction(async (tx) => ...)`.

Not a defect when: the writes are independent and a partial result is acceptable, or the external call is idempotent and queued after commit.

Verified: 2026-12-20 https://developers.cloudflare.com/d1/worker-api/d1-database/
Verified: 2026-12-20 https://www.prisma.io/docs/orm/prisma-client/queries/transactions
Verified: 2026-12-20 https://www.postgresql.org/docs/current/runtime-config-client.html

## Unbounded queries

List queries need a `LIMIT` and an `ORDER BY` that gives a unique order. Without it you get "an unpredictable subset of the query's rows", and different `LIMIT`/`OFFSET` values give inconsistent pages. Rows skipped by `OFFSET` are still computed, so deep offsets are slow. Rows inserted between page fetches shift later pages. Keyset pagination fixes both: filter with a `WHERE` clause for rows after the last one seen. The trade-off is no jumping to an arbitrary page number.

In code: `db.select().from(orders)` or `Order.find({})` in a request handler with no limit, or `ORDER BY created_at LIMIT 20 OFFSET ?` with no unique tiebreaker.

Not a defect when: the table is small and bounded by design (a fixed lookup table), or the query runs in an offline job that streams results.

Verified: 2026-12-20 https://www.postgresql.org/docs/current/queries-limit.html
Verified: 2026-12-20 https://use-the-index-luke.com/no-offset

## N+1 queries

The n+1 problem "occurs when looping through query results and performing one additional query per result." Each item costs a round trip. Fetch related rows in one query instead: a nested read (Prisma `include`), a join, or a single `WHERE id IN (...)` query keyed by the parent IDs.

In code: `for (const u of users) { u.posts = await prisma.post.findMany({ where: { authorId: u.id } }) }`, or the same with `await db.prepare(...).bind(id).first()` per item in D1.

Not a defect when: the ORM batches the calls for you, as Prisma's dataloader does for `findUnique()` calls in the same tick, or the loop is over a small fixed number of items.

Verified: 2026-12-20 https://www.prisma.io/docs/orm/prisma-client/queries/query-optimization-performance

## Platform limits

Cloudflare D1 allows at most 100 bound parameters per query and 100,000 bytes (100 KB) per SQL statement. Per-statement limits apply to each statement inside `db.batch()`. A Worker can run 1000 queries per invocation on Workers Paid and 50 on Free, and these count against subrequest limits. A batch counts as one query. Maximum SQL query duration is 30 seconds, and this also applies to the whole batch call. Workers subrequests per invocation are 50 on Free and 10,000 by default on Paid, configurable up to 10M with the `limits` setting. Each Worker invocation can have six connections waiting for response headers at once.

In code: `db.select().from(t).where(inArray(t.id, ids))` with `ids` from user input or a large list and no chunking, or a multi-row `insert().values(rows)` where rows × columns can exceed 100.

Not a defect when: the list size is capped below the limit by validation or by chunking.

Verified: 2026-12-20 https://developers.cloudflare.com/d1/platform/limits/
Verified: 2026-12-20 https://developers.cloudflare.com/workers/platform/limits/

## Money columns

Store money as integer minor units or an exact decimal type. Postgres `real` and `double precision` are inexact: some values are stored as approximations, and equality comparisons may not work. The Postgres docs say "If you require exact storage and calculations (such as for monetary amounts), use the `numeric` type instead." MySQL `DECIMAL` and `NUMERIC` "store exact numeric data values" and are meant "for example with monetary data."

In code: `price: real("price")` in Drizzle, `Float` on a Prisma money field, `price DOUBLE` in MySQL, or `price REAL` in a D1 table.

Not a defect when: the column holds a measured quantity, not money, or money is stored as integer cents and only converted for display.

Verified: 2026-12-20 https://www.postgresql.org/docs/current/datatype-numeric.html
Verified: 2026-12-20 https://dev.mysql.com/doc/refman/8.4/en/fixed-point-types.html

## Statement timeouts

Postgres `statement_timeout` aborts a statement that runs too long. `lock_timeout` aborts a statement that waits too long for a lock. `idle_in_transaction_session_timeout` ends a session left idle inside an open transaction, so it does not hold locks for an unreasonable time. All three default to 0, which disables them. The docs advise against setting `statement_timeout` or `lock_timeout` in `postgresql.conf` because that affects all sessions, so set them per role, session or pool. In node-postgres, `connectionTimeoutMillis`, `statement_timeout`, `query_timeout` and `idle_in_transaction_session_timeout` all default to no timeout, and the pool `max` is 10.

In code: `new Pool({ connectionString })` with no timeout options, so one slow query or stuck transaction can hold pool clients indefinitely.

Not a defect when: timeouts are set at the role or database level (`ALTER ROLE ... SET statement_timeout`) or by the platform in front of the database.

Verified: 2026-12-20 https://www.postgresql.org/docs/current/runtime-config-client.html
Verified: 2026-12-20 https://node-postgres.com/apis/pool
Verified: 2026-12-20 https://node-postgres.com/apis/client

## Migrations

Change schemas with expand and contract: add the new form, migrate clients, then remove the old form once nothing uses it. Do not rename or drop a column the running version still reads. Postgres lock hazards: `ALTER TABLE` takes `ACCESS EXCLUSIVE` unless noted. A plain `CREATE INDEX` blocks writes until done; `CONCURRENTLY` does not, but cannot run in a transaction block and leaves an invalid index if it fails (drop it and build again). A migration file with several statements sent as one query runs them "as a single transaction" (the Postgres protocol's implicit transaction block), and most migration runners wrap each file in a transaction, so a `CONCURRENTLY` statement belongs alone in its own file, marked for the runner to run outside a transaction. Add constraints `NOT VALID`, then `VALIDATE CONSTRAINT`, which takes only `SHARE UPDATE EXCLUSIVE`. `SET NOT NULL` scans the table unless a valid `CHECK (col IS NOT NULL)` already proves it. Since Postgres 11, `ADD COLUMN` with a constant default needs no table rewrite. squawk has rules such as `require-concurrent-index-creation`, `constraint-missing-not-valid`, `renaming-column` and `ban-drop-column`. strong_migrations recommends ignoring a column in the app before removing it.

In code: `CREATE INDEX ON orders (user_id);` or `ALTER TABLE users RENAME COLUMN name TO full_name;` in the same deploy as the code change.

Not a defect when: the table is new or empty, or the app is stopped during the migration.

Verified: 2026-12-20 https://www.postgresql.org/docs/current/sql-createindex.html
Verified: 2026-12-20 https://www.postgresql.org/docs/current/protocol-flow.html
Verified: 2026-12-20 https://martinfowler.com/bliki/ParallelChange.html
Verified: 2026-12-20 https://www.postgresql.org/docs/current/sql-altertable.html
Verified: 2026-12-20 https://www.postgresql.org/docs/current/sql-createindex.html
Verified: 2026-12-20 https://www.postgresql.org/docs/release/11.0/
Verified: 2026-12-20 https://squawkhq.com/docs/rules
Verified: 2026-12-20 https://github.com/ankane/strong_migrations

## D1 migrations

D1 enforces foreign key constraints in all queries and migrations by default, matching SQLite `PRAGMA foreign_keys = on`. D1 runs every query in an implicit transaction, so user queries cannot change this during a query or migration. To break constraints temporarily, D1 documents `PRAGMA defer_foreign_keys = on`, which defers checks to the end of the current transaction. Unresolved violations then fail with `FOREIGN KEY constraint failed`. Deferring does not disable `ON DELETE CASCADE`, and dropping a parent table can still delete child rows. Setting `defer_foreign_keys = off` discards outstanding violations rather than reporting them. Use `PRAGMA foreign_key_check` to find them. D1 recommends testing table rebuilds on a copy of the data and checking child row counts.

In code: a migration that runs `PRAGMA foreign_keys = OFF;` then `DROP TABLE parent;` to rebuild a table referenced with `ON DELETE CASCADE`.

Not a defect when: no other table references the rebuilt table, or the references use no cascade action.

Verified: 2026-12-20 https://developers.cloudflare.com/d1/sql-api/foreign-keys/

## Deletion order

A delete that spans the database and file or object storage is two operations with no shared transaction. If the row goes first and the storage call fails, the files are orphaned with nothing left to retry from. Keep the work retryable until both parts finish: delete storage first, or write a tombstone or job record in the same transaction and let a worker remove storage and then the record. The outbox pattern stores the outgoing work in the same transaction as the data change and has a separate process carry it out. That process may run a step more than once, so each step must be idempotent. Retries are only safe when an operation "can be retried without any side effects."

In code: `await db.delete(files).where(eq(files.id, id)); await env.BUCKET.delete(key);` with no record left if the second call throws.

Not a defect when: a scheduled sweep reconciles storage against the database, or storage objects expire through a lifecycle rule.

Verified: 2026-12-20 https://microservices.io/patterns/data/transactional-outbox.html
Verified: 2026-12-20 https://builder.aws.com/content/3Ev0BENTyBr0XxzRk5FDZzgNYos/making-retries-safe-with-idempotent-apis

## Backups

"No one really wants to make backups; what people really want are restores" (Google SRE book, Data Integrity), and "Prove that data recovery works with regular exercise, or data recovery won't work." What a plan includes varies: Supabase backs up "all Pro, Team, and Enterprise Plan projects on a daily basis", recommends that free projects "regularly export their data", keeps 7 days on Pro, and says "Database backups do not include objects you store via the Storage API". D1 Time Travel restores "overwrite the database in place". AWS lists "Assuming that a backup exists" as an anti-pattern.

This is a plan setting and a drill, not code. Ask the owner which plan they are on, where uploaded files are backed up, and how long the last test restore took. Restore into a new project, never the live one.

Not a defect when: the profile records the plan, the file backup and the date and duration of the last restore drill.

Verified: 2026-12-20 https://sre.google/sre-book/data-integrity/
Verified: 2026-12-20 https://supabase.com/docs/guides/platform/backups
Verified: 2026-12-20 https://developers.cloudflare.com/d1/reference/time-travel/
Verified: 2026-12-20 https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/rel_backing_up_data_periodic_recovery_testing_data.html

## Query parameters

SQL injection (CWE-89) is second in the 2025 CWE Top 25. A 2026 audit of 200 deployed AI-built apps counted injection as the second largest class: 199 of 1,186 vulnerabilities, in 54% of the apps. OWASP: "use parameterized queries for dynamic data values" and "use fixed application-owned choices for dynamic table names, column names, sort order". Placeholders cannot stand for a column or `ASC`/`DESC`, which is why sort parameters are where a careful codebase still slips. ORMs have raw escapes with the same hole.

In code: `` db.query(`SELECT * FROM users WHERE email = '${email}'`) ``, `cursor.execute(f"... ORDER BY {sort}")`, `$queryRawUnsafe`, `fmt.Sprintf("SELECT ... %s", id)`.

Not a defect when: a tagged template that binds its values (`` sql`... ${id}` `` in Drizzle, postgres.js or Prisma's `$queryRaw`), or a list of `?` marks built from an array's length.

Verified: 2026-12-28 https://cwe.mitre.org/data/definitions/1435.html
Verified: 2026-12-28 https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html
Verified: 2026-12-28 https://arxiv.org/abs/2606.23130

## Database role

OWASP's Database Security cheat sheet: "Do not use the built-in `root`, `sa` or `SYS` accounts", "Do not grant the account administrative rights over the database instance", and "Most applications would only need `SELECT`, `UPDATE` and `DELETE` permissions. The account should not be the owner of the database". In Postgres the owner's rights to alter and drop "cannot be granted or revoked", so an app that connects as the owner can always change the schema.

In code: `postgres://postgres:...@db.example/app`, `user: 'root'`, `GRANT ALL PRIVILEGES ON DATABASE app TO app`, `CREATE ROLE app SUPERUSER`.

Not a defect when: the connection string is for a local database, or for the migration job only. The live grants are not in most repos: say so in `assumptions`.

Verified: 2026-12-28 https://cheatsheetseries.owasp.org/cheatsheets/Database_Security_Cheat_Sheet.html
Verified: 2026-12-28 https://www.postgresql.org/docs/current/ddl-priv.html
