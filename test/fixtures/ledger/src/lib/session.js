import { createHmac, timingSafeEqual, randomBytes, scryptSync } from "node:crypto";
import { config } from "./config.js";
import { db } from "../db/index.js";

const sign = (id) => createHmac("sha256", config.sessionSecret).update(id).digest("base64url");

export function issueSession(userId, orgId) {
  const id = randomBytes(24).toString("base64url");
  db.prepare("INSERT INTO sessions (id_hash, user_id, org_id, expires_at) VALUES (?, ?, ?, ?)").run(hashId(id), userId, orgId, Date.now() + 8 * 3600_000);
  return `${id}.${sign(id)}`;
}

export const hashId = (id) => createHmac("sha256", config.sessionSecret).update(`session:${id}`).digest("hex");

export function readSession(header) {
  const raw = /^Bearer (.+)$/.exec(header || "")?.[1];
  if (!raw) return null;
  const [id, mac] = raw.split(".");
  if (!id || !mac) return null;
  const want = Buffer.from(sign(id)), got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  const row = db.prepare("SELECT sessions.user_id, sessions.org_id, users.role, sessions.expires_at FROM sessions JOIN users ON users.id = sessions.user_id WHERE id_hash = ?").get(hashId(id));
  if (!row || row.expires_at < Date.now()) return null;
  return { userId: row.user_id, orgId: row.org_id, role: row.role };
}

export function endSession(header) {
  const id = /^Bearer (.+)$/.exec(header || "")[1].split(".")[0];
  db.prepare("DELETE FROM sessions WHERE id_hash = ?").run(hashId(id));
}

export function checkPassword(password, stored) {
  const [salt, hash] = stored.split(":");
  const got = scryptSync(password, Buffer.from(salt, "hex"), 64, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return timingSafeEqual(got, Buffer.from(hash, "hex"));
}
