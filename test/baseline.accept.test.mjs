import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, rmSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { start, step, report } from "../lib/review.mjs";
import { mutatedCopy, loadOperators } from "../evals/mutate.mjs";

async function reviewWith(dir) {
  await start(dir, { noTools: true });
  step(dir, { guards: ["requireAuth", "requireAdmin"] });
  for (let i = 0; i < 3; i++) step(dir, {});
  const st = JSON.parse(readFileSync(join(dir, ".plumb/review.json"), "utf8"));
  const leads = st.leads.filter((l) => l.step === "effects");
  step(dir, { leads: leads.map((l) => ({ id: l.id, verdict: "confirmed", finding: { problem: l.problem, fix: l.fix, impact: "Minor" } })) });
  step(dir, {});
  step(dir, { summary: "Ledger with outbound calls; baseline test run with only the effects step answered." });
}

test("ids survive a ten-line shift; --baseline marks new and fixed; --fail-on new exits non-zero only on new", async (t) => {
  const ops = loadOperators();
  const dir = mutatedCopy("ledger", ops.filter((o) => o.id === "mailer-no-timeout"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  await reviewWith(dir);
  const first = report(dir);
  assert.equal(first.json.findings.length, 1);
  const base = join(dir, "baseline.json");
  copyFileSync(join(dir, ".plumb/report.json"), base);
  // Shift the file by ten lines: the id must not change.
  const f = join(dir, "src/lib/mailer.js");
  writeFileSync(f, "\n".repeat(10) + readFileSync(f, "utf8"));
  await reviewWith(dir);
  const again = report(dir, { baseline: base, failOn: "new" });
  assert.equal(again.json.findings[0].id, first.json.findings[0].id);
  assert.equal(again.exit, 0);
  assert.deepEqual(again.json.baseline.new, []);
  // A second defect is new.
  const { applyOperators } = await import("../evals/mutate.mjs");
  applyOperators(dir, ops.filter((o) => o.id === "http-retry-no-jitter"));
  await reviewWith(dir);
  const third = report(dir, { baseline: base, failOn: "new", sarif: true });
  assert.equal(third.exit, 1);
  assert.equal(third.json.baseline.new.length, 1);
  assert.match(third.markdown, /\*\*new\*\*/);
  const sarif = JSON.parse(readFileSync(join(dir, ".plumb/report.sarif"), "utf8"));
  assert.equal(sarif.version, "2.1.0");
  assert.equal(sarif.runs[0].results.length, 2);
  assert.ok(sarif.runs[0].results.every((r) => r.partialFingerprints["plumbFindingId/v1"]));
});
