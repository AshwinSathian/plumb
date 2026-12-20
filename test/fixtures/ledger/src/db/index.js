import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

export const db = new DatabaseSync(process.env.SQLITE_PATH || "ledger.db");
db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 2000;");
db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));

// Runs fn inside one transaction; rolls back if it throws.
export function transaction(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
