import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseGitleaks, parseOsv, runTools, doctor, LOCK } from "../lib/tools.mjs";
import { ROOT } from "./helpers.mjs";

const rec = (f) => readFileSync(join(ROOT, "test/fixtures/tool-output", f), "utf8");

test("gitleaks: recorded 8.30.1 output maps to redacted secrets-in-repo findings", () => {
  const out = parseGitleaks(rec("gitleaks-8.30.1.json"), "/tmp/scan");
  assert.equal(out.length, 2);
  assert.equal(out[0].check, "access.secrets-in-repo");
  assert.equal(out[0].file, "src/config.js");
  assert.equal(out[0].line, 2);
  assert.match(out[0].problem, /generic-api-key secret ending …a1Eu/);
  for (const f of out) assert.ok(!JSON.stringify(f).includes("EXAMPLEnotARealKey"), "full secret leaked");
});

test("osv-scanner: recorded 2.7.1 output maps to one finding per advisory group with the fixed version", () => {
  const out = parseOsv(rec("osv-scanner-2.7.1.json"));
  assert.ok(out.length >= 3);
  assert.ok(out.every((f) => f.check === "surface.vulnerable-dependency"));
  assert.ok(out.some((f) => /lodash@4\.17\.15/.test(f.problem) && /Upgrade lodash to 4\.17\.\d+/.test(f.fix)));
  assert.ok(out.some((f) => f.impact === "Major"));
});

test("network tools are skipped without --network; tools without an adapter are listed", () => {
  const r = runTools(join(ROOT, "test/fixtures/kiosk"), { network: false, only: ["osv-scanner", "squawk"] });
  assert.deepEqual(r.measured, []);
  assert.match(r.ledger.find((l) => l.tool === "osv-scanner").status, /skipped: sends package names/);
  assert.match(r.ledger.find((l) => l.tool === "squawk").status, /no adapter/);
});

test("doctor lists every tool with an install hint and the tested version", () => {
  for (const d of doctor()) { assert.ok(d.install, d.name); assert.ok(d.name in LOCK.tools); }
});
