import { db } from "../db/index.js";
import { log } from "./log.js";

const insert = () => db.prepare("INSERT INTO audit_log (actor_id, action, subject, at) VALUES (?, ?, ?, ?)");

export function audit(actorId, action, subject) {
  try {
    insert().run(actorId, action, subject, Date.now());
  } catch (err) {
    // best-effort: see known-issues.md
    log.warn("audit write failed", { action, message: err.message });
  }
}
