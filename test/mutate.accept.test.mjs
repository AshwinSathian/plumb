import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { loadOperators, checkPins, mutatedCopy, score } from "../evals/mutate.mjs";
import { loadRules } from "../lib/scan.mjs";

test("operators are pinned by sha256", () => assert.deepEqual(checkPins(loadOperators()), []));

test("every lead rule has an operator, and every operator names a decoy", () => {
  const ops = loadOperators();
  const covered = new Set(ops.map((o) => o.rule));
  const missing = loadRules().map((r) => r.id).filter((id) => !covered.has(id));
  assert.deepEqual(missing, []);
  for (const o of ops) assert.ok(o.decoy && o.what, `${o.id} lacks decoy or what`);
});

test("every operator is caught and the clean fixtures raise no lead", () => {
  const r = score();
  assert.equal(r.decoys, 0, r.rows.filter((x) => x.startsWith("decoy")).join("\n"));
  assert.equal(r.caught, r.total, r.rows.filter((x) => x.startsWith("MISSED")).join("\n"));
});

test("a mutated tree does not say which defect is planted", (t) => {
  const ops = loadOperators().filter((o) => o.fixture === "ledger");
  const dir = mutatedCopy("ledger", ops.slice(0, 5));
  t.after(() => import("node:fs").then((fs) => fs.rmSync(dir, { recursive: true, force: true })));
  const words = [...ops.map((o) => o.id), "operator", "mutation", "decoy", "planted"];
  const walk = (d) => readdirSync(d).flatMap((n) => statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]);
  for (const f of walk(dir)) {
    const text = readFileSync(f, "utf8");
    for (const w of words) assert.ok(!text.includes(w), `${f} contains "${w}"`);
  }
});

test("operator files have the documented shape and live in their fixture's folder", () => {
  for (const o of loadOperators()) {
    assert.equal(o.path.split("/")[0], o.fixture, `${o.path}: fixture field`);
    assert.equal(o.path.split("/")[1], `${o.id}.json`, `${o.path}: file name is the id`);
    assert.ok(o.expect?.file && Array.isArray(o.edits) && o.edits.length, `${o.id}: expect.file and edits`);
    assert.ok(o.cross === undefined || typeof o.cross === "boolean", `${o.id}: cross`);
  }
});

test("each model-eval results file states its model, runs and where plumb was not better", () => {
  const dir = new URL("../evals/results/", import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".md"))) {
    const t = readFileSync(new URL(f, dir), "utf8");
    for (const h of ["## Setup", "## Results", "## Not better", "## Limits"]) assert.ok(t.includes(h), `${f}: ${h}`);
  }
});
