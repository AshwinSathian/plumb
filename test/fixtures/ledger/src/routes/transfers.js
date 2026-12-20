import { db, transaction } from "../db/index.js";
import { requireAuth } from "../lib/guards.js";
import { readJson } from "../lib/body.js";

const MAX_PAGE = 100;

function moveFunds(orgId, fromId, toId, amount, key) {
  return transaction(() => {
    const debit = db.prepare("UPDATE accounts SET balance_cents = balance_cents - ? WHERE id = ? AND org_id = ? AND balance_cents >= ?").run(amount, fromId, orgId, amount);
    if (debit.changes !== 1) throw Object.assign(new Error("insufficient funds"), { status: 409 });
    const credit = db.prepare("UPDATE accounts SET balance_cents = balance_cents + ? WHERE id = ? AND org_id = ?").run(amount, toId, orgId);
    if (credit.changes !== 1) throw Object.assign(new Error("no such account"), { status: 404 });
    return db.prepare("INSERT INTO transfers (org_id, from_id, to_id, amount_cents, idempotency_key, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(orgId, fromId, toId, amount, key, Date.now());
  });
}

export default function mount(router) {
  router.post("/v1/transfers", requireAuth, async (req, res) => {
    const key = req.headers["idempotency-key"];
    if (!key || key.length > 100) return res.status(400).json({ error: { code: "idempotency_key_required", message: "Send an Idempotency-Key header" } });
    const seen = db.prepare("SELECT id, amount_cents FROM transfers WHERE org_id = ? AND idempotency_key = ?").get(req.session.orgId, key);
    if (seen) return res.status(200).json({ id: seen.id, amount_cents: seen.amount_cents, replayed: true });
    const body = await readJson(req, res);
    if (!body) return;
    const amount = body.amount_cents;
    if (!Number.isSafeInteger(amount) || amount <= 0) return res.status(422).json({ error: { code: "invalid", message: "amount_cents: a positive integer" } });
    try {
      const out = moveFunds(req.session.orgId, Number(body.from), Number(body.to), amount, key);
      res.status(201).json({ id: Number(out.lastInsertRowid), amount_cents: amount });
    } catch (err) {
      if (!err.status) throw err;
      res.status(err.status).json({ error: { code: err.status === 409 ? "insufficient_funds" : "not_found", message: err.message } });
    }
  });

  router.get("/v1/transfers", requireAuth, async (req, res) => {
    const limit = Math.max(1, Math.min(Math.trunc(Number(req.query.get("limit"))) || 20, MAX_PAGE));
    const rows = db.prepare("SELECT id, from_id, to_id, amount_cents, created_at FROM transfers WHERE org_id = ? ORDER BY id DESC LIMIT ?").all(req.session.orgId, limit);
    res.json({ data: rows });
  });
}
