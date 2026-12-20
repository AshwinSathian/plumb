import test from "node:test";
import assert from "node:assert/strict";
import { tally, findingsOf } from "../evals/tally.mjs";

const key = { applied: [
  { id: "a", cross: true, at: [{ file: "src/routes/admin.js", line: 24 }] },
  { id: "b", cross: false, at: [{ file: "src/lib/mailer.js", line: 8 }] },
] };

test("a finding within ten lines of a planted defect catches it; others are unmatched", () => {
  const r = tally(key, findingsOf([{ where: "src/routes/admin.js:30", impact: "Major" }, { where: "src/lib/http.js:3", impact: "Major" }, { where: "./src/lib/mailer.js:40", impact: "Minor" }]));
  assert.deepEqual([r.caught, r.crossCaught, r.unmatched, r.unmatchedSevere], [1, 1, 2, 1]);
  assert.deepEqual(r.missed, ["b"]);
});

test("a control run counts every finding as unmatched; plumb report.json is read too", () => {
  const r = tally("control", findingsOf({ findings: [{ impact: "Blocker", locations: [{ file: "x.js", line: 1 }, { file: "y.js", line: 2 }] }] }));
  assert.deepEqual([r.defects, r.findings, r.unmatchedSevere], [0, 2, 2]);
});
