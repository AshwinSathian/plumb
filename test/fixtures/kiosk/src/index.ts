import { createOrder, listOrders, ordersByIds } from "./orders";
import { joinQueue } from "./queue";
import { uploadPhoto } from "./photos";
export { StallQueue } from "./queue";

export interface Env {
  DB: D1Database;
  QUEUES: DurableObjectNamespace;
  RECEIPTS_URL: string;
  RECEIPTS_TOKEN: string;
  PHOTOS: R2Bucket;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/orders" && request.method === "POST") return createOrder(request, env, ctx);
    if (url.pathname === "/api/orders" && request.method === "GET") return listOrders(url, env);
    if (url.pathname === "/api/orders/batch" && request.method === "POST") return ordersByIds(request, env);
    if (url.pathname === "/api/photos" && request.method === "POST") return uploadPhoto(request, env);
    if (url.pathname.startsWith("/api/stalls/") && request.method === "POST") return joinQueue(url, env);
    return Response.json({ error: { code: "not_found", message: "No such route" } }, { status: 404 });
  },
};
