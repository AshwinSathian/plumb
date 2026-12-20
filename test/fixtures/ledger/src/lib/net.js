import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const PRIVATE = [/^10\./, /^127\./, /^169\.254\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./, /^0\./, /^::1$/, /^f[cd]/i, /^fe80/i];

// Refuses URLs that are not https or that resolve to a private, loopback or link-local address.
export async function assertPublicUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw Object.assign(new Error("not a URL"), { status: 400 }); }
  if (u.protocol !== "https:") throw Object.assign(new Error("https only"), { status: 400 });
  const addrs = isIP(u.hostname) ? [{ address: u.hostname }] : await lookup(u.hostname, { all: true });
  if (addrs.some((a) => PRIVATE.some((p) => p.test(a.address)))) throw Object.assign(new Error("private address"), { status: 400 });
  return u;
}
