const WINDOW_MS = 60_000;
const MAX_KEYS = 50_000;
const buckets = new Map();

// Fixed-window limit per client address and route. Old windows are dropped on each call and the table
// is capped, so a flood of new addresses cannot grow it without bound.
export function rateLimit(max) {
  return async (req, res) => {
    const now = Date.now();
    for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k);
    if (buckets.size >= MAX_KEYS) buckets.delete(buckets.keys().next().value);
    const key = `${req.socket.remoteAddress}|${req.url.split("?")[0]}`;
    const b = buckets.get(key) || { count: 0, reset: now + WINDOW_MS };
    b.count++;
    buckets.set(key, b);
    if (b.count > max) {
      res.set("Retry-After", String(Math.ceil((b.reset - now) / 1000)));
      return res.status(429).json({ error: { code: "rate_limited", message: "Too many attempts" } });
    }
  };
}
