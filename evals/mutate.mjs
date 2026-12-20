#!/usr/bin/env node
// Mutation eval for the engine's leads. Each operator in evals/operators/<fixture>/ plants one defect
// in a copy of the clean fixture by exact-text edits (never a runtime flag the model could read).
//   --score            scan each clean fixture (every lead there is a decoy hit), then each operator alone;
//                      exit 1 on any miss or decoy hit.
//   --apply <fixture> <id…|--all> --out <dir> [--key <file>]   write a mutated copy for model evals, and the
//                      answer key (where each defect landed) outside it.
//   --pin              rewrite evals/operators.sha256 after editing operators.
import { readFileSync, writeFileSync, readdirSync, mkdtempSync, cpSync, rmSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Repo } from "../lib/files.mjs";
import { buildInventory } from "../lib/inventory.mjs";
import { allLeads } from "../lib/scan.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OPS = join(ROOT, "evals", "operators"), PINS = join(ROOT, "evals", "operators.sha256");
const FIXTURES = join(ROOT, "test", "fixtures");
const sha = (s) => createHash("sha256").update(s).digest("hex");

export function loadOperators() {
  const out = [];
  for (const fx of readdirSync(OPS).sort()) for (const f of readdirSync(join(OPS, fx)).filter((x) => x.endsWith(".json")).sort())
    out.push({ path: `${fx}/${f}`, text: readFileSync(join(OPS, fx, f), "utf8"), ...JSON.parse(readFileSync(join(OPS, fx, f), "utf8")) });
  return out;
}

export function checkPins(ops) {
  const pins = new Map(readFileSync(PINS, "utf8").trim().split("\n").map((l) => l.split(/\s+/).reverse()));
  const bad = ops.filter((o) => pins.get(o.path) !== sha(o.text)).map((o) => o.path);
  for (const p of pins.keys()) if (!ops.some((o) => o.path === p)) bad.push(`${p} (pinned, missing)`);
  return bad;
}

// Applies the operators' edits to dir in order. Each find must occur exactly once at the time it applies.
export function applyOperators(dir, ops) {
  for (const o of ops) for (const e of o.edits) {
    const p = join(dir, e.file);
    if (e.find === null) { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, e.replace); continue; }
    const t = readFileSync(p, "utf8"), n = t.split(e.find).length - 1;
    if (n !== 1) throw new Error(`${o.id}: edit to ${e.file} matches ${n} times`);
    writeFileSync(p, t.replace(e.find, () => e.replace));
  }
}

export function mutatedCopy(fixture, ops) {
  const dir = mkdtempSync(join(tmpdir(), `plumb-${fixture}-`));
  cpSync(join(FIXTURES, fixture), dir, { recursive: true, filter: (s) => !/[/\\]\.plumb([/\\]|$)/.test(s) });
  applyOperators(dir, ops);
  return dir;
}

export const leadsOf = (dir) => { const repo = new Repo(dir); return allLeads(repo, buildInventory(repo)).leads; };

export function score() {
  const ops = loadOperators(), rows = [];
  let decoys = 0;
  for (const fx of [...new Set(ops.map((o) => o.fixture))]) {
    const clean = leadsOf(join(FIXTURES, fx));
    decoys += clean.length;
    for (const l of clean) rows.push(`decoy hit  ${fx}: ${l.rule} at ${l.file}:${l.line}`);
  }
  let caught = 0;
  for (const o of ops) {
    const dir = mutatedCopy(o.fixture, [o]);
    try {
      const hit = leadsOf(dir).find((l) => l.rule === o.rule && l.file === o.expect.file && (!o.expect.text || l.quote.includes(o.expect.text) || (l.problem || "").includes(o.expect.text)));
      if (hit) caught++;
      rows.push(`${hit ? "caught" : "MISSED"}     ${o.fixture}/${o.id}: ${o.rule}${hit ? ` at ${hit.file}:${hit.line}` : ` (expected in ${o.expect.file})`}`);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  return { rows, caught, total: ops.length, decoys };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === "--pin") {
    const ops = loadOperators();
    writeFileSync(PINS, ops.map((o) => `${sha(o.text)}  ${o.path}`).join("\n") + "\n");
    console.log(`pinned ${ops.length} operators`);
  } else if (args[0] === "--score") {
    const bad = checkPins(loadOperators());
    if (bad.length) { console.error(`operators changed since pinned (run --pin after review): ${bad.join(", ")}`); process.exit(1); }
    const { rows, caught, total, decoys } = score();
    console.log(rows.join("\n"));
    console.log(`\ncaught: ${caught}/${total}\ndecoys hit: ${decoys}`);
    process.exit(caught === total && decoys === 0 ? 0 : 1);
  } else if (args[0] === "--apply") {
    const [fixture, ...rest] = args.slice(1);
    const out = rest[rest.indexOf("--out") + 1];
    if (!fixture || !rest.includes("--out") || !out) { console.error("usage: mutate.mjs --apply <fixture> <id…|--all> --out <dir>"); process.exit(2); }
    const ids = rest.filter((x, i) => !x.startsWith("--") && rest[i - 1] !== "--out" && rest[i - 1] !== "--key");
    const all = loadOperators().filter((o) => o.fixture === fixture);
    const ops = rest.includes("--all") ? all : all.filter((o) => ids.includes(o.id));
    if (existsSync(out)) { console.error(`${out} exists; give a new directory`); process.exit(2); }
    cpSync(join(FIXTURES, fixture), out, { recursive: true, filter: (s) => !/[/\\]\.plumb([/\\]|$)/.test(s) });
    const applied = [], skipped = [], key = [];
    for (const o of ops) {
      // Where each edit lands, for scoring: the line its new text starts on (or where removed text was).
      const before = o.edits.map((e) => { if (e.find === null) return { file: e.file, line: 1 }; const t = existsSync(join(out, e.file)) ? readFileSync(join(out, e.file), "utf8") : ""; const i = t.indexOf(e.find); return { file: e.file, line: i < 0 ? 0 : t.slice(0, i).split("\n").length }; });
      try { applyOperators(out, [o]); applied.push(o.id); key.push({ id: o.id, rule: o.rule, cross: !!o.cross, what: o.what, at: before.filter((b) => b.line) }); } catch (e) { skipped.push(`${o.id} (${e.message})`); }
    }
    if (rest.includes("--key")) writeFileSync(rest[rest.indexOf("--key") + 1], JSON.stringify({ fixture, applied: key }, null, 1));
    console.log(`applied ${applied.length}: ${applied.join(", ")}${skipped.length ? `\nskipped ${skipped.length} that conflict with an earlier one: ${skipped.join("; ")}` : ""}`);
  } else {
    console.log("usage: node evals/mutate.mjs --score | --pin | --apply <fixture> <id…|--all> --out <dir>");
  }
}
