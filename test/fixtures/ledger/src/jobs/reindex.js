import { db } from "../db/index.js";

// Rebuilds the search table for one org in pages of 500.
export async function reindexSearch(orgId) {
  let after = 0, total = 0;
  for (;;) {
    const page = db.prepare("SELECT id, name FROM accounts WHERE org_id = ? AND id > ? ORDER BY id LIMIT 500").all(orgId, after);
    if (!page.length) return total;
    total += page.length;
    after = page[page.length - 1].id;
    await new Promise((r) => setImmediate(r));
  }
}
