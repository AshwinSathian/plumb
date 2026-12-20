import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { listen } from "./fixtures/livesvc/server.js";
import { start } from "../lib/review.mjs";
import { assertLoopback, probe } from "../lib/live.mjs";
import { copy } from "./helpers.mjs";

test("only loopback addresses are probed", () => {
  for (const ok of ["http://127.0.0.1:8080", "http://localhost:3000", "http://[::1]:9000", "http://127.5.5.5"]) assert.ok(assertLoopback(ok));
  for (const bad of ["http://10.0.0.5", "https://example.com", "http://169.254.169.254", "http://0.0.0.0:80", "file:///etc/passwd", "http://127.0.0.1.example.com"]) assert.throws(() => assertLoopback(bad), /loopback|http and https|needs a URL/, bad);
});

test("safe methods only without --allow-writes; findings are Proven with a replayable .hurl", async (t) => {
  const { server, seen, port } = await listen();
  t.after(() => server.close());
  const dir = copy("livesvc", t);
  const r = await start(dir, { noTools: true, live: `http://127.0.0.1:${port}` });
  assert.deepEqual([...new Set(seen)], ["GET"]);
  const checks = r.state.measured.map((m) => m.check);
  assert.ok(checks.includes("access.function-guard"));
  assert.ok(checks.includes("contract.status-truthful"));
  const proofs = readdirSync(join(dir, ".plumb/proofs"));
  assert.ok(proofs.length >= 2);
  assert.match(readFileSync(join(dir, ".plumb/proofs", proofs[0]), "utf8"), /^# plumb [\w.-]+: .*\n(GET|HEAD) http:\/\/127\.0\.0\.1:\d+\/\S+\nHTTP \d{3}\n/);
});

test("--allow-writes adds malformed-body probes, which find the 500", async (t) => {
  const { server, seen, port } = await listen();
  t.after(() => server.close());
  const r = await probe(`http://127.0.0.1:${port}`, { entries: [{ id: "R1", kind: "route", method: "POST", path: "/api/items", file: "server.js", line: 15, guards: [] }] }, { allowWrites: true });
  assert.ok(seen.includes("POST"));
  assert.ok(r.measured.some((m) => m.check === "contract.input-schema-first"));
});

test("a probe never sends a write without the flag, even if asked", async () => {
  const sent = [];
  const fake = async (url, o) => { sent.push(o.method); return new Response("{}", { status: 404, headers: { "content-type": "application/json" } }); };
  await probe("http://127.0.0.1:1", { entries: [{ id: "R1", kind: "route", method: "POST", path: "/x", file: "a.js", line: 1, guards: [] }] }, { fetchImpl: fake });
  assert.ok(sent.every((m) => m === "GET" || m === "HEAD"), sent.join());
});
