import { db, transaction } from "../db/index.js";
import { requireAuth } from "../lib/guards.js";
import { readJson } from "../lib/body.js";

export default function mount(router) {
  router.post("/v1/invoices", requireAuth, async (req, res) => {
    const key = req.headers["idempotency-key"];
    if (!key) return res.status(400).json({ error: { code: "idempotency_key_required", message: "Send an Idempotency-Key header" } });
    const body = await readJson(req, res);
    if (!body) return;
    if (!Number.isSafeInteger(body.amount_cents) || body.amount_cents <= 0 || typeof body.email !== "string")
      return res.status(422).json({ error: { code: "invalid", message: "amount_cents and email are required" } });
    if (!db.prepare("SELECT 1 FROM accounts WHERE id = ? AND org_id = ?").get(Number(body.account), req.session.orgId))
      return res.status(422).json({ error: { code: "invalid", message: "account is not one of yours" } });
    const id = transaction(() => {
      const inv = db.prepare("INSERT INTO invoices (org_id, account_id, amount_cents, email, idempotency_key, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (org_id, idempotency_key) DO NOTHING").run(req.session.orgId, Number(body.account), body.amount_cents, body.email, key, Date.now());
      if (inv.changes === 0) return null;
      db.prepare("INSERT INTO outbox (kind, payload, created_at) VALUES ('invoice_email', ?, ?)").run(JSON.stringify({ invoice: Number(inv.lastInsertRowid), to: body.email }), Date.now());
      return Number(inv.lastInsertRowid);
    });
    if (id === null) return res.status(200).json({ replayed: true });
    res.status(201).json({ id, status: "open" });
  });

  router.get("/v1/invoices/:id", requireAuth, async (req, res) => {
    const row = db.prepare("SELECT id, amount_cents, status, email, created_at FROM invoices WHERE id = ? AND org_id = ?").get(Number(req.params.id), req.session.orgId);
    if (!row) return res.status(404).json({ error: { code: "not_found", message: "No such invoice" } });
    db.prepare("UPDATE invoices SET view_count = view_count + 1 WHERE id = ?").run(row.id);
    res.json(row);
  });
}
