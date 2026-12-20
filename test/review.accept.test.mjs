import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { start, step, report, status, source } from "../lib/review.mjs";
import { copy } from "./helpers.mjs";

// The full loop on the clean ledger with no findings: every entry appears in Coverage (C5).
test("seven steps then report: Coverage lists every entry; unanswered checks are not passes", async (t) => {
  const dir = copy("ledger", t);
  const s = await start(dir, { noTools: true });
  assert.match(s.text, /step 1 of 7: surface/);
  assert.match(s.text, /<repo-data>/);
  let r = step(dir, { guards: ["requireAuth", "requireAdmin", "rateLimit"], read: ["R1"] });
  assert.ok(r.advanced, r.text);
  for (const name of ["contract", "access", "data", "effects", "failure"]) { r = step(dir, { clear: [], read: [] }); assert.ok(r.advanced, `${name}: ${r.text.slice(0, 400)}`); }
  r = step(dir, { summary: "ledger moves money between accounts of one organisation and emails invoices through an outbox." });
  assert.ok(r.advanced);
  assert.match(status(dir), /all done/);
  const rep = report(dir);
  const ev = JSON.parse(readFileSync(join(dir, ".plumb", "evidence.json"), "utf8"));
  for (const e of ev.entries) assert.ok(rep.markdown.includes(`| ${e.id} | ${e.method} |`), `${e.id} missing from Coverage`);
  assert.match(rep.markdown, /Checks not checked \(\d+\)/);
  assert.match(rep.markdown, /_No findings\._/);
  assert.ok(existsSync(join(dir, ".plumb", "report.json")));
});

test("refusals keep what passed; the step does not advance until leads are answered", async (t) => {
  const dir = copy("ledger", t);
  const { mutatedCopy, loadOperators } = await import("../evals/mutate.mjs");
  const m = mutatedCopy("ledger", loadOperators().filter((o) => o.id === "debug-env-gate"));
  t.after(() => import("node:fs").then((fs) => fs.rmSync(m, { recursive: true, force: true })));
  await start(m, { noTools: true });
  let r = step(m, { guards: ["requireAuth", "ghostGuard"] });
  assert.match(r.text, /"ghostGuard" does not occur/);
  assert.equal(r.advanced, false);
  const st = JSON.parse(readFileSync(join(m, ".plumb", "review.json"), "utf8"));
  const lead = st.leads.find((l) => l.check === "surface.env-gated-guard");
  r = step(m, { guards: ["requireAuth", "requireAdmin"] });
  assert.match(r.text, new RegExp(`Unanswered leads for surface.*${lead.id}`));
  r = step(m, { leads: [{ id: lead.id, verdict: "rejected", why: "short" }] });
  assert.match(r.text, /15\+ characters/);
  r = step(m, { leads: [{ id: lead.id, verdict: "confirmed", finding: { problem: "GET /v1/admin/debug/sessions lists sessions and only NODE_ENV hides it.", fix: "Put requireAuth and requireAdmin on the route.", impact: "Major", scenario: "On a staging deploy with NODE_ENV unset, an anonymous GET returns 100 session rows." } }] });
  assert.ok(r.advanced, r.text);
  assert.match(r.text, /step 2 of 7: contract/);
  void dir;
});

test("not JSON is refused; source reads numbered lines and refuses paths outside the repo", async (t) => {
  const dir = copy("ledger", t);
  await start(dir, { noTools: true });
  assert.match(step(dir, "{nope").text, /Not JSON/);
  assert.match(source(dir, "src/routes/health.js:4-5"), /^<repo-data file="src\/routes\/health\.js">\n4\t/);
  assert.match(source(dir, "../../../etc/passwd"), /not a file in the repo/);
});
