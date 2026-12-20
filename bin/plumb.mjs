#!/usr/bin/env node
// plumb: evidence-graded API and backend review. See `plumb --help`.
import { readFileSync } from "node:fs";
import { VERSION, start, step, current, report, verify, verdict, source, status } from "../lib/review.mjs";
import { lookup, brief, loadChecks } from "../lib/checks.mjs";
import { doctor } from "../lib/tools.mjs";
import { Repo } from "../lib/files.mjs";
import { buildInventory } from "../lib/inventory.mjs";
import { allLeads } from "../lib/scan.mjs";

const HELP = `plumb ${VERSION}: evidence-graded API and backend review

Review loop (an agent drives it; each command prints what to do next):
  plumb review start <repo> [--compact] [--no-tools] [--network] [--diff <base-ref>]
                            [--live http://127.0.0.1:PORT [--allow-writes]]
  plumb review step <repo> --json '<answer>' | --file <answer.json> | -   (stdin)
  plumb review current <repo>            print the current step packet again
  plumb review status <repo>
  plumb review verify <repo>             second-look packets for Blockers and Majors
  plumb review verdict <repo> --json '{"id","verdict","why"}'
  plumb review report <repo> [--json] [--sarif] [--baseline <old report.json>] [--fail-on new|Blocker|Major|Minor]
  plumb review source <repo> <path[:line[-line]]>

Without a model:
  plumb scan <repo> [--json]             inventory and scanner leads only
  plumb lookup <check id | words>        a check and the source it rests on
  plumb brief <what you are building>    the checks to get right before you build it
  plumb doctor                           which external tools are present
  plumb mcp                              serve the review loop over MCP (stdio)

plumb reads the repo and writes only to <repo>/.plumb/. It never installs, runs repo scripts, or
sends anything over the network unless you pass --network (osv-scanner) or --live (loopback only).`;

const VALUED = new Set(["--json", "--file", "--diff", "--live", "--baseline", "--fail-on"]);
const argv = process.argv.slice(2), opts = {}, positional = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  // --json takes a value only for step and verdict; elsewhere it is a switch.
  if (VALUED.has(a) && !(a === "--json" && !(positional[0] === "review" && ["step", "verdict"].includes(positional[1])))) opts[a] = argv[++i];
  else if (a.startsWith("--")) opts[a] = true;
  else positional.push(a);
}
const flag = (n) => opts[n] === true;
const opt = (n) => (typeof opts[n] === "string" ? opts[n] : undefined);
const out = (s) => process.stdout.write(s.endsWith("\n") ? s : s + "\n");
const fail = (s, code = 2) => { process.stderr.write(`plumb: ${s}\n`); process.exit(code); };

function answer() {
  if (opt("--json") !== undefined) return opt("--json");
  if (opt("--file")) return readFileSync(opt("--file"), "utf8");
  if (positional.includes("-")) return readFileSync(0, "utf8");
  fail("give the answer with --json '<object>', --file <path> or - (stdin)");
}

async function main() {
  const [cmd, sub] = positional;
  if (!cmd || flag("--help") || positional.includes("-h") || cmd === "help") return out(HELP);
  if (flag("--version") || cmd === "version") return out(VERSION);
  if (cmd === "lookup") return out(lookup(positional.slice(1).join(" ")));
  if (cmd === "brief") return out(brief(positional.slice(1).join(" ")));
  if (cmd === "doctor") {
    const rows = doctor();
    const cat = loadChecks();
    out(rows.map((d) => `${d.present ? "present" : "missing"}  ${d.name.padEnd(12)} ${d.present ? `${d.version} at ${d.path}` : `install: ${d.install}`}  covers ${d.covers}${d.adapter ? "" : " (no adapter in this release)"}${d.network ? " (network: only with --network)" : ""}${d.pinned ? `; tested with ${d.pinned}` : ""}`).join("\n"));
    return out(`\ncatalogue: ${cat.byId.size} checks${cat.errors.length ? `, ${cat.errors.length} errors:\n${cat.errors.join("\n")}` : ", no errors"}\nnode ${process.versions.node}`);
  }
  if (cmd === "mcp") { const { serve } = await import("../lib/mcp.mjs"); return serve(); }
  if (cmd === "scan") {
    const repoPath = positional[1] || ".";
    const repo = new Repo(repoPath), inv = buildInventory(repo), { leads, matrix } = allLeads(repo, inv);
    if (flag("--json")) return out(JSON.stringify({ targets: inv.targets, stack: inv.stack, entries: inv.entries, guards: inv.guards, matrix: matrix.rows, kept: inv.kept, leads }, null, 1));
    out(`${inv.entries.length} entry points, ${leads.length} leads, targets ${inv.targets.join(", ")}`);
    for (const e of inv.entries) out(`${e.id.padEnd(5)} ${e.kind.padEnd(8)} ${e.method.padEnd(6)} ${e.path}  ${e.file}:${e.line}`);
    for (const l of leads) out(`${l.id.padEnd(5)} ${l.check.padEnd(34)} ${l.file}:${l.line}  ${l.problem}`);
    return;
  }
  if (cmd !== "review") fail(`unknown command "${cmd}". plumb --help lists the commands.`);
  const repo = positional[2] && positional[2] !== "-" ? positional[2] : ".";
  switch (sub) {
    case "start": {
      const live = opt("--live");
      const r = await start(repo, { compact: flag("--compact"), noTools: flag("--no-tools"), network: flag("--network"), diff: opt("--diff"), live, allowWrites: flag("--allow-writes") });
      return out(r.text);
    }
    case "step": { const r = step(repo, answer(), { compact: flag("--compact") || undefined }); out(r.text); if (r.error) process.exit(2); return; }
    case "current": return out(current(repo, { compact: flag("--compact") || undefined }));
    case "status": return out(status(repo));
    case "verify": return out(verify(repo).text);
    case "verdict": return out(verdict(repo, answer()).text);
    case "source": { if (!positional[3]) fail("give path[:line[-line]]"); return out(source(repo, positional[3])); }
    case "report": {
      const r = report(repo, { sarif: flag("--sarif"), baseline: opt("--baseline"), failOn: opt("--fail-on") });
      out(flag("--json") ? JSON.stringify(r.json, null, 1) : `${r.markdown}\nWritten: ${r.files.join(", ")}`);
      process.exitCode = r.exit;
      return;
    }
    default: fail(`unknown review command "${sub}". plumb --help lists the commands.`);
  }
}

main().catch((e) => fail(e.message, 1));
