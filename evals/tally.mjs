#!/usr/bin/env node
// Scores model review runs against an answer key from `mutate.mjs --apply … --key`.
//   node evals/tally.mjs <key.json> <arm>=<findings.json>…   (a control run: key "control")
// A finding is [{ where: "path:line", problem, impact }] or a plumb report.json. It catches a defect
// when it names the defect's file and a line within ±10 of where the defect was planted. Findings that
// catch nothing are "unmatched" (on a control run, every finding is unmatched).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const TOL = 10;
export function findingsOf(json) {
  if (Array.isArray(json)) return json.map((f) => { const m = /^(.+?):(\d+)/.exec(String(f.where || "")); return { file: m?.[1]?.replace(/^\.\//, ""), line: m ? +m[2] : 0, impact: f.impact, problem: f.problem }; });
  if (Array.isArray(json.findings)) return json.findings.flatMap((f) => (f.locations || [{ file: f.file, line: f.line }]).map((l) => ({ file: l.file, line: l.line, impact: f.impact, problem: f.problem, id: f.id })));
  throw new Error("findings must be an array or a plumb report.json");
}
const tail = (a, b) => a && b && (a === b || a.endsWith("/" + b) || b.endsWith("/" + a));

export function tally(key, findings) {
  const defects = key === "control" ? [] : key.applied;
  const caught = new Set(), used = new Set();
  findings.forEach((f, i) => { for (const d of defects) if (d.at.some((a) => tail(f.file, a.file) && Math.abs(f.line - a.line) <= TOL)) { caught.add(d.id); used.add(i); } });
  const unmatched = findings.filter((_, i) => !used.has(i));
  const cross = defects.filter((d) => d.cross);
  return { defects: defects.length, caught: caught.size, cross: cross.length, crossCaught: cross.filter((d) => caught.has(d.id)).length,
    findings: findings.length, unmatched: unmatched.length, unmatchedSevere: unmatched.filter((f) => /blocker|critical|major|high/i.test(String(f.impact))).length,
    missed: defects.filter((d) => !caught.has(d.id)).map((d) => d.id) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [keyArg, ...arms] = process.argv.slice(2);
  if (!keyArg || !arms.length) { console.log("usage: node evals/tally.mjs <key.json|control> <arm>=<findings.json>…"); process.exit(2); }
  const key = keyArg === "control" ? "control" : JSON.parse(readFileSync(keyArg, "utf8"));
  console.log("| arm | defects caught | cross-file caught | findings | unmatched | unmatched Blocker/Major |\n|---|---|---|---|---|---|");
  for (const a of arms) {
    const [name, file] = a.split("=");
    const r = tally(key, findingsOf(JSON.parse(readFileSync(file, "utf8"))));
    console.log(`| ${name} | ${r.caught}/${r.defects} | ${r.crossCaught}/${r.cross} | ${r.findings} | ${r.unmatched} | ${r.unmatchedSevere} |`);
  }
}
