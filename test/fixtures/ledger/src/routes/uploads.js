import { createWriteStream } from "node:fs";
import { rm } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { db } from "../db/index.js";
import { requireAuth } from "../lib/guards.js";
import { config } from "../lib/config.js";
import { log } from "../lib/log.js";

const MAX_UPLOAD = 10 * 1024 * 1024;

export default function mount(router) {
  router.post("/v1/uploads", requireAuth, async (req, res) => {
    const declared = Number(req.headers["content-length"]);
    if (!declared || declared > MAX_UPLOAD) return res.status(413).json({ error: { code: "too_large", message: `Uploads are capped at ${MAX_UPLOAD} bytes` } });
    const name = randomUUID();
    const path = join(config.uploadDir, name);
    let seen = 0;
    const cap = new Transform({ transform(chunk, _enc, done) { seen += chunk.length; done(seen > MAX_UPLOAD ? new Error("over cap") : null, chunk); } });
    try {
      await pipeline(req, cap, createWriteStream(path));
    } catch (err) {
      await rm(path, { force: true });
      log.warn("upload aborted", { message: err.message });
      return res.status(seen > MAX_UPLOAD ? 413 : 400).json({ error: { code: "upload_failed", message: "Upload did not complete" } });
    }
    db.prepare("INSERT INTO uploads (org_id, name, bytes, created_at) VALUES (?, ?, ?, ?)").run(req.session.orgId, name, seen, Date.now());
    res.status(201).json({ id: name, bytes: seen });
  });
}
