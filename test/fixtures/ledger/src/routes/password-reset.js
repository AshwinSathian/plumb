import { randomBytes, createHash } from "node:crypto";
import { db } from "../db/index.js";
import { readJson } from "../lib/body.js";
import { rateLimit } from "../lib/limiter.js";

export default function mount(router) {
  // Same answer whether or not the address exists, so the endpoint cannot list accounts.
  router.post("/v1/password-reset", rateLimit(5), async (req, res) => {
    const body = await readJson(req, res, 2048);
    if (!body) return;
    const user = db.prepare("SELECT id, email FROM users WHERE email = ?").get(String(body.email || ""));
    if (user) {
      const code = randomBytes(32).toString("base64url");
      db.prepare("INSERT INTO outbox (kind, payload, created_at) VALUES ('reset_email', ?, ?)").run(JSON.stringify({ to: user.email, code_hash: createHash("sha256").update(code).digest("hex"), code }), Date.now());
    }
    res.status(202).json({ message: "If the address has an account, a reset link is on its way" });
  });
}
