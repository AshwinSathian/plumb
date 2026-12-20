import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { Repo } from "../lib/files.mjs";
import { findEntries, buildInventory } from "../lib/inventory.mjs";
import { scan } from "../lib/scan.mjs";
import { start, step, current } from "../lib/review.mjs";
import { STEPS, loadChecks } from "../lib/checks.mjs";
import { copy } from "./helpers.mjs";

function repoOf(t, files) {
  const dir = mkdtempSync(join(tmpdir(), "plumb-stack-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [f, s] of Object.entries(files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), s); }
  return new Repo(dir);
}
const routes = (repo) => findEntries(repo).map((e) => `${e.method} ${e.path}`).sort();

test("entry points: Next.js, Astro, Express-style, NestJS, FastAPI, Go net/http", (t) => {
  assert.deepEqual(routes(repoOf(t, { "package.json": '{"dependencies":{"next":"15"}}', "app/api/orders/[id]/route.ts": "export async function GET() {}\nexport async function DELETE() {}\n" })), ["DELETE /api/orders/{id}", "GET /api/orders/{id}"]);
  assert.deepEqual(routes(repoOf(t, { "package.json": '{"dependencies":{"astro":"5"}}', "src/pages/api/feed.ts": "export const GET = async () => new Response('x');\n" })), ["GET /api/feed"]);
  assert.deepEqual(routes(repoOf(t, { "server/app.js": "app.get('/users/:id', auth, (req, res) => {\n  res.json({});\n});\nconst r = await client.get('/not-a-route');\n" })), ["GET /users/{id}"]);
  assert.deepEqual(routes(repoOf(t, { "src/orders.controller.ts": "@Controller('orders')\nexport class C {\n  @Post(':id/refund')\n  refund() {\n  }\n}\n" })), ["POST /orders/{id}/refund"]);
  assert.deepEqual(routes(repoOf(t, { "api/main.py": "@app.post('/items/{item_id}')\nasync def create(item_id: int):\n    return {}\n" })), ["POST /items/{item_id}"]);
  assert.deepEqual(routes(repoOf(t, { "server/main.go": "func main() {\n\thttp.HandleFunc(\"POST /pay\", pay)\n}\nfunc pay(w http.ResponseWriter, r *http.Request) {\n}\n" })), ["POST /pay"]);
});

test("Python and Go lead patterns", (t) => {
  const repo = repoOf(t, {
    "api/main.py": "import requests, os\nSECRET = os.environ.get('JWT_SECRET', 'dev')\n@app.get('/proxy')\ndef proxy(url: str):\n    return requests.get(url).text\n",
    "server/retry.go": "package main\nfunc call() {\n\tfor attempt := 0; attempt < 3; attempt++ {\n\t}\n}\n",
  });
  const inv = buildInventory(repo);
  const rules = scan(repo, inv).map((l) => l.rule);
  assert.ok(rules.includes("secret-default"), rules.join());
  assert.ok(rules.includes("outbound-no-timeout"), rules.join());
});

test("each step's packet lists that step's checks and the submit shape", async (t) => {
  const dir = copy("ledger", t);
  await start(dir, { noTools: true });
  const all = loadChecks();
  step(dir, { guards: ["requireAuth", "requireAdmin"] });
  for (const name of STEPS.slice(1)) {
    const p = current(dir);
    assert.match(p, new RegExp(`step ${STEPS.indexOf(name) + 1} of 7: ${name}`));
    const ids = [...all.byId.values()].filter((c) => c.step === name && (c.targets.includes("all") || c.targets.some((x) => ["http", "node", "postgres", "sqlite", "openapi"].includes(x))) && !c.needs.includes("scale") && !c.needs.includes("owner")).map((c) => c.id);
    for (const id of ids) assert.ok(p.includes(id), `${name} packet lacks ${id}`);
    for (const c of all.byId.values()) if (c.step === name && c.needs.includes("owner")) assert.ok(!p.includes(c.id), `${name} packet lists owner check ${c.id}`);
    assert.match(p, /Submit: plumb review step/);
    step(dir, name === "redteam" ? { summary: "A small money-moving API with an outbox for email and one public webhook." } : {});
  }
  if (current(dir).includes("access")) assert.fail("did not advance");
  assert.match(current(dir), /All seven steps are done/);
});

test("compact packets are smaller", async (t) => {
  const a = copy("ledger", t), b = copy("ledger", t);
  const full = (await start(a, { noTools: true })).text, small = (await start(b, { noTools: true, compact: true })).text;
  assert.ok(small.length < full.length * 0.8, `${small.length} vs ${full.length}`);
  void readFileSync;
});
