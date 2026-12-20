import { createHmac, timingSafeEqual } from "node:crypto";
import { db, transaction } from "../db/index.js";
import { config } from "../lib/config.js";

const TOLERANCE_S = 300;

function authentic(raw, header) {
  const [t, v1] = String(header || "").split(",").map((p) => p.split("=")[1]);
  if (!t || !v1 || Math.abs(Date.now() / 1000 - Number(t)) > TOLERANCE_S) return false;
  const want = Buffer.from(createHmac("sha256", config.webhookSecret).update(`${t}.${raw}`).digest("hex"));
  const got = Buffer.from(v1);
  return want.length === got.length && timingSafeEqual(want, got);
}

export default function mount(router) {
  router.post("/v1/webhooks/payments", async (req, res) => {
    const chunks = [];
    for await (const c of req) {
      chunks.push(c);
      if (chunks.reduce((n, x) => n + x.length, 0) > 256 * 1024) return res.status(413).json({ error: { code: "too_large", message: "Body too large" } });
    }
    const raw = Buffer.concat(chunks).toString("utf8");
    if (!authentic(raw, req.headers["payments-signature"])) return res.status(401).json({ error: { code: "bad_signature", message: "Signature check failed" } });
    const event = JSON.parse(raw);
    transaction(() => {
      const fresh = db.prepare("INSERT OR IGNORE INTO payment_events (event_id, received_at) VALUES (?, ?)").run(event.id, Date.now());
      if (fresh.changes === 0) return;
      if (event.type === "invoice.paid") db.prepare("UPDATE invoices SET status = 'paid' WHERE id = ? AND status = 'open'").run(event.data.invoice);
    });
    res.status(200).json({ received: true });
  });
}
