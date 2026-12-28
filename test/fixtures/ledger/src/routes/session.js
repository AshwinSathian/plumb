import { db } from "../db/index.js";
import { readJson } from "../lib/body.js";
import { rateLimit } from "../lib/limiter.js";
import { requireAuth } from "../lib/guards.js";
import { issueSession, endSession, checkPassword } from "../lib/session.js";
import { log } from "../lib/log.js";

export default function mount(router) {
  router.post("/v1/login", rateLimit(10), async (req, res) => {
    const body = await readJson(req, res, 4096);
    if (!body) return;
    const user = db.prepare("SELECT id, org_id, password, disabled FROM users WHERE email = ?").get(String(body.email || ""));
    const ok = user && !user.disabled && checkPassword(String(body.password || ""), user.password);
    if (!ok) {
      log.info("login refused", { email_domain: String(body.email || "").split("@")[1] });
      return res.status(401).json({ error: { code: "bad_credentials", message: "Email or password is wrong" } });
    }
    res.status(201).json({ session: issueSession(user.id, user.org_id) });
  });

  router.post("/v1/logout", requireAuth, async (req, res) => {
    endSession(req.headers.authorization);
    res.status(204).end();
  });
}
