// External tools: detected on PATH, run with fixed arguments, never installed or fetched. Each adapter
// turns the tool's JSON into measured findings (M ids) on a catalogue check. Secrets never leave this
// module in full: type, file:line and the last four characters only.
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { join, relative, isAbsolute, sep } from "node:path";
import { ROOT } from "./checks.mjs";
import { isTest } from "./files.mjs";
import { redact } from "./findings.mjs";

export const LOCK = JSON.parse(readFileSync(join(ROOT, "tools.lock.json"), "utf8"));

export function which(bin) {
  for (const dir of (process.env.PATH || "").split(":")) {
    const p = join(dir, bin);
    try { execFileSync(p, ["--version"], { stdio: "ignore", timeout: 5000 }); return p; } catch (e) { if (e.code !== "ENOENT" && e.status !== undefined) return p; }
  }
  return null;
}

function versionOf(path, args) {
  try { return /\d+\.\d+\.\d+/.exec(execFileSync(path, args, { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "pipe"] }))?.[0] || "unknown"; } catch { return "unknown"; }
}

const relTo = (root, f) => { const r = isAbsolute(f) ? relative(root, f) : f; return r.split(sep).join("/"); };

// gitleaks dir: secrets in the working tree.
export function parseGitleaks(json, root) {
  return (JSON.parse(json || "[]") || []).map((x) => {
    const file = relTo(root, x.File);
    const test = isTest(file);
    return { tool: "gitleaks", check: "access.secrets-in-repo", impact: test ? "Minor" : "Blocker", file, line: x.StartLine,
      problem: `${x.RuleID} secret ending ${redact(x.Secret)} committed in ${file}${test ? " (a test path: confirm it is a fake)" : ""}.`,
      fix: "Revoke and rotate the credential, then remove it from the tree and history and load it from the environment or a secret store.",
      key: `${x.RuleID}|${file}|${redact(x.Secret)}` };
  });
}

// osv-scanner scan source: one finding per advisory group per package.
export function parseOsv(json) {
  const out = [];
  for (const r of JSON.parse(json || "{}").results || [])
    for (const p of r.packages || [])
      for (const g of p.groups || []) {
        const vulns = (p.vulnerabilities || []).filter((v) => g.ids.includes(v.id));
        const fixed = vulns.flatMap((v) => (v.affected || []).flatMap((a) => (a.ranges || []).flatMap((rg) => rg.events.filter((e) => e.fixed).map((e) => e.fixed))));
        const sev = Number(g.max_severity) || 0;
        out.push({ tool: "osv-scanner", check: "surface.vulnerable-dependency", impact: sev >= 7 ? "Major" : sev >= 4 ? "Minor" : "Polish", file: r.source.path, line: 1,
          problem: `${p.package.name}@${p.package.version} (${p.package.ecosystem}) has ${g.aliases?.find((a) => a.startsWith("CVE-")) || g.ids[0]}${vulns[0]?.summary ? `: ${vulns[0].summary}` : ""}${g.max_severity ? ` (CVSS ${g.max_severity})` : ""}.`,
          fix: fixed.length ? `Upgrade ${p.package.name} to ${fixed.sort()[0]} or later.` : `No fixed version is published; check whether the vulnerable function is reachable and record the decision.`,
          key: `${p.package.name}|${g.ids[0]}` });
      }
  return out;
}

export const TOOLS = [
  { name: "gitleaks", covers: "access.secrets-in-repo", network: false, adapter: true, versionArgs: ["version"],
    run: (bin, root) => parseGitleaks(execFileSync(bin, ["dir", root, "--no-banner", "--report-format", "json", "--report-path", "-", "--exit-code", "0", "--log-level", "error", "--max-target-megabytes", "2"],
      { encoding: "utf8", timeout: 120_000, maxBuffer: 32 << 20, stdio: ["ignore", "pipe", "ignore"] }), root) },
  { name: "osv-scanner", covers: "surface.vulnerable-dependency", network: true, adapter: true,
    run: (bin, root) => {
      let out;
      try { out = execFileSync(bin, ["scan", "source", "-r", root, "--format", "json", "--allow-no-lockfiles"], { encoding: "utf8", timeout: 180_000, maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "ignore"] }); }
      catch (e) { if (e.status === 1 && e.stdout) out = e.stdout; else throw e; } // exit 1 means vulnerabilities found
      return parseOsv(out).map((f) => ({ ...f, file: relTo(root, f.file) }));
    } },
  // Known tools without an adapter in this release: listed so `doctor` and Coverage say what is not checked.
  { name: "squawk", covers: "data.migration-lock", adapter: false },
  { name: "oasdiff", covers: "contract.no-breaking-change", adapter: false },
  { name: "vacuum", covers: "contract.spec-agrees", adapter: false },
];

// gitleaks obeys a config and an ignore file in the folder it scans, so the repo can silence it.
const ownRules = (root) => {
  const own = [".gitleaks.toml", ".gitleaksignore"].filter((f) => existsSync(join(root, f)));
  return own.length ? `; the repo's own ${own.join(" and ")} applied, so read what ${own.length > 1 ? "they allow" : "it allows"}` : "";
};

export function doctor() {
  return TOOLS.map((t) => {
    const path = which(t.name), lock = LOCK.tools[t.name] || {};
    return { name: t.name, covers: t.covers, present: !!path, path, version: path ? versionOf(path, t.versionArgs || ["--version"]) : null, pinned: lock.version, install: lock.install, adapter: t.adapter, network: !!t.network };
  });
}

// Runs every present tool with an adapter. Network tools only when allowed. Returns measured findings
// and a ledger of what ran, what was missing and what was skipped.
export function runTools(root, { network = false, only = null } = {}) {
  const measured = [], ledger = [];
  for (const t of TOOLS) {
    if (only && !only.includes(t.name)) continue;
    if (!t.adapter) { ledger.push({ tool: t.name, covers: t.covers, status: "no adapter in this release" }); continue; }
    if (t.network && !network) { ledger.push({ tool: t.name, covers: t.covers, status: "skipped: sends package names to a remote API; run with --network" }); continue; }
    const bin = which(t.name);
    if (!bin) { ledger.push({ tool: t.name, covers: t.covers, status: `missing: ${LOCK.tools[t.name]?.install || "install it"}` }); continue; }
    try {
      const found = t.run(bin, root);
      measured.push(...found);
      ledger.push({ tool: t.name, covers: t.covers, status: `ran ${versionOf(bin, t.versionArgs || ["--version"])}: ${found.length} result${found.length === 1 ? "" : "s"}${t.name === "gitleaks" ? ownRules(root) : ""}` });
    } catch (e) {
      ledger.push({ tool: t.name, covers: t.covers, status: `failed: ${String(e.message).split("\n")[0].slice(0, 120)}` });
    }
  }
  return { measured, ledger };
}
