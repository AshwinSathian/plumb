import { db } from "../db/index.js";
import { deliver } from "../lib/mailer.js";
import { log } from "../lib/log.js";

const SUBJECTS = { invoice_email: "Your invoice", reset_email: "Reset your password" };
const BODIES = {
  invoice_email: (p) => `Invoice ${p.invoice} is ready.`,
  reset_email: (p) => `Your password reset code is ${p.code}.`,
};

// Sends pending outbox rows every five seconds. A row is marked sent only after the mail API accepts it;
// the row id is the idempotency key, so a crash between send and mark cannot send twice.
async function drain() {
  const rows = db.prepare("SELECT id, kind, payload FROM outbox WHERE sent_at IS NULL AND attempts < 8 ORDER BY id LIMIT 50").all();
  for (const row of rows) {
    try {
      const p = JSON.parse(row.payload);
      await deliver({ to: p.to, subject: SUBJECTS[row.kind], text: BODIES[row.kind](p), key: `outbox-${row.id}` });
      db.prepare("UPDATE outbox SET sent_at = ? WHERE id = ?").run(Date.now(), row.id);
    } catch (err) {
      db.prepare("UPDATE outbox SET attempts = attempts + 1 WHERE id = ?").run(row.id);
      log.warn("outbox send failed", { id: row.id, message: err.message });
    }
  }
}

export function startOutbox() {
  const tick = () => drain().catch((err) => log.error("outbox drain crashed", { message: err.message })).finally(() => setTimeout(tick, 5000));
  setTimeout(tick, 5000);
}
