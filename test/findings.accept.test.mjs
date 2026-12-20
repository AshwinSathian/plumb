import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { Repo } from "../lib/files.mjs";
import { buildInventory } from "../lib/inventory.mjs";
import { loadChecks } from "../lib/checks.mjs";
import { validateFinding, addFinding, resolveWhere, mdEscape, redact } from "../lib/findings.mjs";
import { FIX } from "./helpers.mjs";

const repo = new Repo(join(FIX, "ledger"));
const inv = buildInventory(repo);
const ctx = { repo, checks: loadChecks().byId, leads: [], kept: inv.kept.map((k) => ({ ...k, verdict: "kept" })), measured: [] };
const base = { check: "contract.status-truthful", where: "src/routes/previews.js:16", quote: "return res.status(502).json", problem: "The preview route answers 502 for an unreachable page.", fix: "Keep it.", impact: "Minor" };
const v = (o) => validateFinding({ ...base, ...o }, ctx);

test("a valid finding gets Basis from the check and the line the quote is on", () => {
  const r = v({});
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.finding.basis, "Spec");
  assert.equal(r.finding.proof, "Pattern");
  assert.equal(r.finding.file, "src/routes/previews.js");
});

test("refuses unknown checks with the nearest ids", () => assert.match(v({ check: "contract.status-truthfull" }).error, /nearest: contract\.status-truthful/));
test("refuses a where outside the repo or past the end", () => {
  assert.match(v({ where: "../../etc/passwd:1" }).error, /not a file in the repo/);
  assert.match(v({ where: "src/routes/previews.js:999" }).error, /has \d+ lines/);
});
test("refuses a quote that is not near the line", () => assert.match(v({ quote: "something else entirely" }).error, /is not at src\/routes\/previews\.js/));
test("refuses hedged and generic wording", () => {
  assert.match(v({ problem: "This could potentially confuse clients." }).error, /hedges/);
  assert.match(v({ fix: "Follow best practices for errors." }).error, /would fit any codebase/);
});
test("a Major needs a scenario", () => assert.match(v({ impact: "Major" }).error, /needs a scenario/));

test("caps: Pattern lowers a Blocker to Major; Traced with two hops keeps it", () => {
  const s = "POST /v1/link-previews with an unreachable URL returns 502 to every caller.";
  const p = v({ impact: "Blocker", scenario: s, check: "access.ssrf-user-url", where: "src/routes/previews.js:15", quote: "const page = await fetch(target" });
  assert.equal(p.finding.impact, "Major");
  assert.match(p.notes.join(), /Pattern allows at most Major/);
  const t = v({ impact: "Blocker", scenario: s, check: "access.ssrf-user-url", where: "src/routes/previews.js:15", quote: "const page = await fetch(target", proof: "Traced",
    trace: ["src/routes/previews.js:7 router.post(\"/v1/link-previews\"", "src/routes/previews.js:15 const page = await fetch(target"] });
  assert.equal(t.error, undefined, t.error);
  assert.equal(t.finding.impact, "Blocker");
  assert.equal(t.finding.trace.length, 2);
});

test("a check's own max caps Impact (Guide-style and Major checks)", () => {
  const r = v({ check: "contract.error-shape-one", impact: "Blocker", scenario: "GET /nope answers text/plain while every other error is JSON with error.code." });
  assert.equal(r.finding.impact, "Major");
});

test("Absent is refused when a searched term is in the code", () => {
  const r = v({ check: "access.rate-limit-auth-paths", where: "src/routes/session.js:8", quote: "router.post(\"/v1/login\"", proof: "Absent", searched: ["rateLimit", "throttle"], impact: "Major", scenario: "An attacker posts 10,000 passwords a minute to /v1/login." });
  assert.match(r.error, /"rateLimit" occurs at/);
  const ok = v({ check: "access.rate-limit-auth-paths", where: "src/routes/session.js:8", quote: "router.post(\"/v1/login\"", proof: "Absent", searched: ["captcha", "turnstile"], impact: "Blocker", scenario: "An attacker posts 10,000 passwords a minute to /v1/login." });
  assert.equal(ok.finding.impact, "Major");
  assert.deepEqual(ok.finding.searched, ["captcha", "turnstile"]);
});

test("a kept location is refused unless the finding names the entry and says why", () => {
  const f = { check: "failure.swallowed-catch", where: "src/lib/audit.js:12", quote: "log.warn(\"audit write failed\"", problem: "Audit failures are logged and dropped.", fix: "Fail the request." };
  assert.match(v(f).error, /covered by K\d/);
  const k = ctx.kept.find((x) => x.file === "src/lib/audit.js").id;
  const r = v({ ...f, kept_override: { id: k, why: "Audit of admin actions is a legal requirement here, unlike the general audit log." } });
  assert.equal(r.error, undefined, r.error);
});

test("findings with one cause merge into one row with many locations; ids ignore line moves", () => {
  const list = [];
  const a = v({ cause: "no-deadline" }).finding, b = v({ cause: "no-deadline", where: "src/routes/accounts.js:22", quote: "return res.status(404).json" }).finding;
  assert.equal(addFinding(list, a).merged, false);
  assert.equal(addFinding(list, b).merged, true);
  assert.equal(list.length, 1);
  assert.equal(list[0].locations.length, 2);
  const moved = { ...v({}).finding, line: 99 };
  assert.equal(addFinding([], v({}).finding).id, addFinding([], moved).id);
});

test("resolveWhere accepts #L anchors and ranges", () => assert.deepEqual(resolveWhere(repo, "src/routes/previews.js#L15-L17"), { file: "src/routes/previews.js", line: 15, end: 17 }));
test("markdown escaping defuses links and tags; secrets keep four characters", () => {
  assert.equal(mdEscape("[x](https://e.com) <img>"), "\\[x\\](https:\\/\\/e.com) \\<img\\>");
  assert.equal(redact("abcdefgh1234"), "…1234");
});
