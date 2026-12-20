// Production pool. Every statement and idle transaction has a ceiling, so one slow query cannot hold
// a connection until the pool is exhausted.
export async function createPool(connectionString) {
  const { default: pg } = await import("pg");
  return new pg.Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 5_000,
    idle_in_transaction_session_timeout: 10_000,
  });
}
