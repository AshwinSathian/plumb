import type { Env } from "./index";

const MAX_PAGE = 50;
const CHUNK = 90; // D1 allows 100 bound parameters per query.

async function sendReceipt(env: Env, orderId: number, email: string) {
  const res = await fetch(env.RECEIPTS_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RECEIPTS_TOKEN}`, "Content-Type": "application/json", "Idempotency-Key": `order-${orderId}` },
    body: JSON.stringify({ orderId, email }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) console.error("receipt failed", { orderId, status: res.status });
}

export async function createOrder(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const key = request.headers.get("Idempotency-Key");
  if (!key) return Response.json({ error: { code: "idempotency_key_required", message: "Send an Idempotency-Key header" } }, { status: 400 });
  const body = (await request.json()) as { stall: string; email: string; items: { sku: string; qty: number; price_cents: number }[] };
  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 40)
    return Response.json({ error: { code: "invalid", message: "items: 1 to 40 lines" } }, { status: 422 });
  const total = body.items.reduce((n, i) => n + i.qty * i.price_cents, 0);
  const order = await env.DB.prepare("INSERT INTO orders (stall, email, total_cents, idempotency_key, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id")
    .bind(body.stall, body.email, total, key, Date.now()).first<{ id: number }>();
  if (!order) return Response.json({ replayed: true }, { status: 200 });
  await env.DB.batch(body.items.map((i) => env.DB.prepare("INSERT INTO order_items (order_id, sku, qty, price_cents) VALUES (?, ?, ?, ?)").bind(order.id, i.sku, i.qty, i.price_cents)));
  ctx.waitUntil(sendReceipt(env, order.id, body.email));
  return Response.json({ id: order.id, total_cents: total }, { status: 201 });
}

export async function listOrders(url: URL, env: Env): Promise<Response> {
  const limit = Math.max(1, Math.min(Math.trunc(Number(url.searchParams.get("limit"))) || 20, MAX_PAGE));
  const { results } = await env.DB.prepare("SELECT id, stall, total_cents, created_at FROM orders ORDER BY id DESC LIMIT ?").bind(limit).all();
  return Response.json({ data: results });
}

export async function ordersByIds(request: Request, env: Env): Promise<Response> {
  const { ids } = (await request.json()) as { ids: number[] };
  if (!Array.isArray(ids) || ids.length > 500) return Response.json({ error: { code: "invalid", message: "ids: up to 500" } }, { status: 422 });
  const out: unknown[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    const marks = part.map(() => "?").join(",");
    const { results } = await env.DB.prepare(`SELECT id, stall, total_cents FROM orders WHERE id IN (${marks})`).bind(...part).all();
    out.push(...results);
  }
  return Response.json({ data: out });
}
