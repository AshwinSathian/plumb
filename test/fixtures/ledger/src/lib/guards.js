import { readSession } from "./session.js";

export async function requireAuth(req, res) {
  const s = readSession(req.headers.authorization);
  if (!s) return res.status(401).json({ error: { code: "unauthenticated", message: "Sign in first" } });
  req.session = s;
}

export async function requireAdmin(req, res) {
  if (req.session?.role !== "admin") return res.status(403).json({ error: { code: "forbidden", message: "Admins only" } });
}
