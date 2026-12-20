import { DurableObject } from "cloudflare:workers";
import type { Env } from "./index";

const STALLS = new Set(["north-1", "north-2", "south-1", "south-2", "south-3"]);

// One object per stall: the set of stalls is fixed, so the number of objects is too.
export async function joinQueue(url: URL, env: Env): Promise<Response> {
  const stall = url.pathname.split("/")[3];
  if (!STALLS.has(stall)) return Response.json({ error: { code: "not_found", message: "No such stall" } }, { status: 404 });
  const stub = env.QUEUES.get(env.QUEUES.idFromName(stall));
  return stub.fetch("https://queue/join", { method: "POST" });
}

export class StallQueue extends DurableObject {
  async fetch(): Promise<Response> {
    const next = ((await this.ctx.storage.get<number>("next")) ?? 0) + 1;
    await this.ctx.storage.put("next", next);
    return Response.json({ ticket: next });
  }
}
