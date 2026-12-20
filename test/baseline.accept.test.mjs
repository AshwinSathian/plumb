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

test("a baseline finding this run did not report is fixed only if its quoted code is gone", async (t) => {
  const dir = mutatedCopy("ledger", loadOperators().filter((o) => o.id === "mailer-no-timeout"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  await reviewWith(dir);
  report(dir);
  const base = join(dir, "baseline.json");
  copyFileSync(join(dir, ".plumb/report.json"), base);
  // Same code, but this run rejects the lead: the finding is unchanged, not fixed.
  await start(dir, { noTools: true });
  step(dir, { guards: ["requireAuth", "requireAdmin"] });
  for (let i = 0; i < 3; i++) step(dir, {});
  const st = JSON.parse(readFileSync(join(dir, ".plumb/review.json"), "utf8"));
  step(dir, { leads: st.leads.filter((l) => l.step === "effects").map((l) => ({ id: l.id, verdict: "rejected", why: "The reviewer misread the mailer call as having a signal." })) });
  step(dir, {});
  step(dir, { summary: "Ledger re-reviewed; the reviewer rejected the timeout lead this time." });
  let r = report(dir, { baseline: base });
  assert.equal(r.json.baseline.fixed.length, 0);
  assert.equal(r.json.baseline.unchanged.length, 1);
  assert.match(r.markdown, /Not found again, but the cited code is unchanged \(1\)/);
  // Moving the code does not make it fixed.
  const f = join(dir, "src/lib/mailer.js");
  writeFileSync(f, "\n".repeat(10) + readFileSync(f, "utf8"));
  r = report(dir, { baseline: base });
  assert.equal(r.json.baseline.unchanged.length, 1);
  // The real fix adds a line next to the quoted one: now it is fixed.
  writeFileSync(f, readFileSync(f, "utf8").replace("    body: JSON.stringify({ to, subject, text }),\n", "    body: JSON.stringify({ to, subject, text }),\n    signal: AbortSignal.timeout(10_000),\n"));
  r = report(dir, { baseline: base });
  assert.equal(r.json.baseline.fixed.length, 1);
  assert.equal(r.json.baseline.unchanged.length, 0);
});

test("diff: a clipped long quote and a measured location still match unchanged code", async (t) => {
  const { diff, contextOf } = await import("../lib/findings.mjs");
  const { Repo } = await import("../lib/files.mjs");
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "plumb-diff-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const long = `  db.run(${"y".repeat(170)});`;
  writeFileSync(join(dir, "a.js"), `const a = 1;\n${long}\nconst b = 2;\n`);
  const repo = new Repo(dir), ls = repo.lines("a.js");
  const loc = { file: "a.js", line: 2, quote: long.trim().slice(0, 159) + "…", ctx: contextOf(ls, 2) };
  const r = diff([], { findings: [{ id: "x", locations: [loc] }] }, repo);
  assert.equal(r.unchanged.length, 1);
  assert.equal(r.fixed.length, 0);
});
