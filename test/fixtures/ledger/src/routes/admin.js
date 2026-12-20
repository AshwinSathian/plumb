import { db, transaction } from "../db/index.js";
import { requireAuth, requireAdmin } from "../lib/guards.js";
import { audit } from "../lib/audit.js";
import { reindexSearch } from "../jobs/reindex.js";

export default function mount(router) {
  router.get("/v1/admin/users", requireAuth, requireAdmin, async (req, res) => {
    const rows = db.prepare("SELECT id, email, role, disabled FROM users WHERE org_id = ? ORDER BY id LIMIT 200").all(req.session.orgId);
    res.json({ data: rows });
  });

  router.post("/v1/admin/users/:id/disable", requireAuth, requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    const changed = transaction(() => {
      const u = db.prepare("UPDATE users SET disabled = 1 WHERE id = ? AND org_id = ?").run(id, req.session.orgId);
      if (u.changes === 1) db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
      return u.changes;
    });
    if (!changed) return res.status(404).json({ error: { code: "not_found", message: "No such user" } });
    audit(req.session.userId, "user.disable", String(id));
    res.status(204).end();
  });

  router.post("/v1/admin/reindex", requireAuth, requireAdmin, async (req, res) => {
    const count = await reindexSearch(req.session.orgId);
    res.status(200).json({ reindexed: count });
  });

  router.delete("/v1/admin/sessions/:userId", requireAuth, requireAdmin, async (req, res) => {
    db.prepare("DELETE FROM sessions WHERE user_id = ? AND org_id = ?").run(Number(req.params.userId), req.session.orgId);
    res.status(204).end();
  });
}
