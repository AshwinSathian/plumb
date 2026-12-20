import test from "node:test";
import assert from "node:assert/strict";
import { Repo } from "../lib/files.mjs";
import { buildInventory, guardMatrix } from "../lib/inventory.mjs";
import { guardLeads } from "../lib/scan.mjs";
import { mutatedCopy, loadOperators } from "../evals/mutate.mjs";
import { join } from "node:path";
import { FIX } from "./helpers.mjs";
import { rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";

const matrixOf = (dir, guards) => { const repo = new Repo(dir), inv = buildInventory(repo); const m = guardMatrix(repo, inv.entries, guards); return { repo, inv, m, leads: guardLeads(repo, inv, m, 1) }; };

test("clean ledger: every admin route carries requireAdmin; no outliers", () => {
  const { m } = matrixOf(join(FIX, "ledger"), ["requireAuth", "requireAdmin", "rateLimit"]);
  assert.deepEqual(m.outliers, []);
  for (const r of m.rows.filter((r) => r.path.startsWith("/v1/admin"))) assert.ok(r.guards.includes("requireAdmin"), r.path);
});

test("one admin route without requireAdmin is an outlier its siblings point at", (t) => {
  const dir = mutatedCopy("ledger", loadOperators().filter((o) => o.id === "admin-missing-guard"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { leads } = matrixOf(dir, ["requireAuth", "requireAdmin"]);
  assert.equal(leads.length, 1);
  assert.match(leads[0].problem, /POST \/v1\/admin\/reindex lacks requireAdmin, which 2 of 3/);
  assert.equal(leads[0].check, "access.sibling-guard");
});

test("public-by-nature routes and webhooks are never outliers; kept entries suppress leads", () => {
  const { m, leads } = matrixOf(join(FIX, "ledger"), ["requireAuth"]);
  assert.ok(!m.outliers.some((o) => /login|password|webhooks|health/.test(m.rows.find((r) => r.id === o.id).path)));
  assert.deepEqual(leads, []);
});

test("an inline NODE_ENV gate counts as a guard (env-gate) and its absence on a sibling is a lead", (t) => {
  const dir = join(tmpdir(), `plumb-envgate-${process.pid}`);
  mkdirSync(join(dir, "app/api/enrich/[id]"), { recursive: true });
  mkdirSync(join(dir, "app/api/enrich/backfill"), { recursive: true });
  mkdirSync(join(dir, "app/api/enrich/preview"), { recursive: true });
  mkdirSync(join(dir, "app/api/enrich/stats"), { recursive: true });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const gated = `export async function POST() {\n  if (process.env.NODE_ENV !== "development") return new Response(null, { status: 404 });\n  return Response.json({ ok: true });\n}\n`;
  writeFileSync(join(dir, "package.json"), '{"dependencies":{"next":"15.0.0"}}');
  writeFileSync(join(dir, "app/api/enrich/preview/route.ts"), gated);
  writeFileSync(join(dir, "app/api/enrich/stats/route.ts"), gated);
  writeFileSync(join(dir, "app/api/enrich/backfill/route.ts"), gated);
  writeFileSync(join(dir, "app/api/enrich/[id]/route.ts"), `export async function POST() {\n  return Response.json({ wiped: true });\n}\n`);
  const { leads } = matrixOf(dir, []);
  assert.equal(leads.length, 1);
  assert.match(leads[0].problem, /POST \/app\/api\/enrich\/\{id\}|POST \/api\/enrich\/\{id\} lacks env-gate/);
});
