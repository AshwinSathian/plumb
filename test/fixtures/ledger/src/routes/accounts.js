import { db } from "../db/index.js";
import { requireAuth } from "../lib/guards.js";
import { readJson, pick } from "../lib/body.js";
import { audit } from "../lib/audit.js";

const MAX_PAGE = 100;
const accounts = {
  create: (row) => db.prepare("INSERT INTO accounts (org_id, name, created_at) VALUES (?, ?, ?)").run(row.org_id, row.name, row.created_at),
};

export default function mount(router) {
  router.get("/v1/accounts", requireAuth, async (req, res) => {
    const limit = Math.max(1, Math.min(Math.trunc(Number(req.query.get("limit"))) || 20, MAX_PAGE));
    const after = Number(req.query.get("after")) || 0;
    const rows = db.prepare("SELECT id, name, balance_cents FROM accounts WHERE org_id = ? AND id > ? ORDER BY id LIMIT ?").all(req.session.orgId, after, limit + 1);
    const more = rows.length > limit;
    res.json({ data: rows.slice(0, limit), next: more ? String(rows[limit - 1].id) : null });
  });

  router.get("/v1/accounts/:id", requireAuth, async (req, res) => {
    const row = db.prepare("SELECT id, name, balance_cents, created_at FROM accounts WHERE id = ? AND org_id = ?").get(Number(req.params.id), req.session.orgId);
    if (!row) return res.status(404).json({ error: { code: "not_found", message: "No such account" } });
    res.json(row);
  });

  router.post("/v1/accounts", requireAuth, async (req, res) => {
    const body = await readJson(req, res);
    if (!body) return;
    if (typeof body.name !== "string" || !body.name.trim() || body.name.length > 80)
      return res.status(422).json({ error: { code: "invalid", message: "name: 1 to 80 characters" } });
    const input = pick(body, ["name"]);
    const out = accounts.create({ ...input, org_id: req.session.orgId, created_at: Date.now() });
    audit(req.session.userId, "account.create", String(out.lastInsertRowid));
    res.status(201).json({ id: Number(out.lastInsertRowid), name: input.name, balance_cents: 0 });
  });
}
