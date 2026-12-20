import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { Repo } from "../lib/files.mjs";
import { buildInventory, keptCovers } from "../lib/inventory.mjs";
import { FIX } from "./helpers.mjs";

const inv = buildInventory(new Repo(join(FIX, "ledger")));

test("known-issues bullets and deliberate comments become kept candidates", () => {
  assert.ok(inv.kept.some((k) => k.from === "doc" && /GET \/health` is public on purpose/.test(k.text)));
  assert.ok(inv.kept.some((k) => k.from === "code" && k.file === "src/lib/audit.js"));
});

test("a doc entry covers the files it names; a comment covers 25 lines of its own file", () => {
  const doc = inv.kept.find((k) => /health/.test(k.text));
  assert.ok(keptCovers(doc, "src/routes/health.js", 5));
  assert.ok(!keptCovers(doc, "src/routes/accounts.js", 5));
  const code = inv.kept.find((k) => k.from === "code");
  assert.ok(keptCovers(code, code.file, code.line + 20));
  assert.ok(!keptCovers(code, code.file, code.line + 40));
});

test("a .plumb.md profile is read", async () => {
  const { profileOf } = await import("../lib/inventory.mjs");
  const repo = { has: () => true, lines: () => ["scale: several services, thousands of requests a second", "tenancy: multi", "gateway: Cloudflare rate limits login", "owner: payments team"] };
  const p = profileOf(repo);
  assert.equal(p.scale, true);
  assert.equal(p.tenancy, "multi");
  assert.match(p.gateway, /Cloudflare/);
  assert.deepEqual(p.notes, ["owner: payments team"]);
});
