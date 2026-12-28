// Applies rules/leads.json to the repo and the inventory. Every hit is a lead: a place the model must
// read and confirm or reject. Leads never become findings on their own.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./checks.mjs";
import { isCode, isTest, lang } from "./files.mjs";
import { regionLines, blockEnd, MUTATING, keptCovers, guardMatrix } from "./inventory.mjs";

// "(?i)" at the start of a pattern means case-insensitive (JavaScript has no inline flag).
export const re = (s) => (s == null ? null : s.startsWith("(?i)") ? new RegExp(s.slice(4), "i") : new RegExp(s));
export const RULES_FILE = process.env.PLUMB_RULES || join(ROOT, "rules", "leads.json");
export const loadRules = (file = RULES_FILE) => JSON.parse(readFileSync(file, "utf8")).rules;

const comment = (t) => /^\s*(\/\/|#(?!\s*include)|\*|\/\*|--)/.test(t);
const isMigration = (f) => /migrat|drizzle\/\d|\/\d{3,}[_-][^/]*\.sql$/i.test(f);

function checkFor(rule, targets, name = "") {
  for (const [pat, id] of Object.entries(rule.checkByName || {})) if (re(pat).test(name)) return id;
  for (const [t, id] of Object.entries(rule.checkByTarget || {})) if (targets.includes(t)) return id;
  return rule.check;
}

// Deploy paths: package scripts, CI workflows, container and platform config.
const OPS = /(^|\/)(package\.json|Dockerfile[^/]*|Procfile|vercel\.json|netlify\.toml|render\.ya?ml|railway\.(json|toml)|fly\.toml|app\.ya?ml)$|^\.github\/workflows\/[^/]+\.ya?ml$/;
// Files that build, expose or run the service: images, Compose, Terraform, server config, CI.
const INFRA = /(^|\/)([^/]*Dockerfile[^/]*|Containerfile|(docker-)?compose[^/]*\.ya?ml|sshd_config)$|\.(tf|conf)$|^\.github\/workflows\/[^/]+\.ya?ml$/;
// Files that reach the browser or hold its configuration count here too: client code and .env templates.
const ENVFILE = /(^|\/)\.env(\.[\w-]+)?$/;

function filesFor(repo, rule) {
  const path = re(rule.path), unlessPath = re(rule.unlessPath);
  return repo.files.filter((f) => {
    if (isTest(f)) return false;
    if (rule.type === "line" && ((path && !path.test(f)) || unlessPath?.test(f))) return false;
    if (rule.files === "infra") return INFRA.test(f);
    if (rule.files === "all") return isCode(f) || ENVFILE.test(f) || INFRA.test(f) || f.endsWith(".sql");
    if (rule.files === "sql") return f.endsWith(".sql") && (!rule.migrationsOnly || isMigration(f));
    if (rule.files === "ops") return OPS.test(f) && !/(^|\/)node_modules\//.test(f);
    if (rule.files === "any") return isCode(f) || ENVFILE.test(f);
    if (!repo.server(f)) return false;
    return !rule.langs || rule.langs.includes(lang(f));
  });
}

// Does the running code hold this pattern? A test or a comment that mentions a control is not the control.
const repoHas = (repo, pat) => repo.grep(pat, { max: 200, tests: false }).some((h) => !comment(h.text));

function lineRule(repo, rule, inv, push) {
  const m = re(rule.match), unless = re(rule.unless), unlessBefore = re(rule.unlessBefore), unlessLine = re(rule.unlessLine), req = re(rule.requireWindow);
  const unlessFile = re(rule.unlessFile), requireFile = re(rule.requireFile), reqBefore = re(rule.requireBefore), fn = re(rule.fnName ? `(?i)${rule.fnName}` : null);
  const unlessRepo = re(rule.unlessRepo), enclosing = re(rule.enclosing);
  if (unlessRepo && repoHas(repo, unlessRepo)) return;
  const inEntry = rule.inEntry ? new Map() : null;
  if (inEntry) for (const e of inv.entries) for (const l of regionLines(repo, e)) inEntry.set(`${l.file}:${l.line}`, e.id);
  const files = filesFor(repo, rule);
  // unlessCorpus: a pattern with $1 (the match's first group) that, found anywhere in the rule's files,
  // clears the hit. For a table created in one migration and given row-level security in another.
  const corpus = rule.unlessCorpus ? files.map((f) => repo.text(f)).join("\n") : null;
  for (const f of files) {
    const text = repo.text(f);
    if (unlessFile && unlessFile.test(text)) continue;
    if (requireFile && !requireFile.test(text)) continue;
    const ls = repo.lines(f);
    for (let i = 0; i < ls.length; i++) {
      const l = ls[i];
      if (!m.test(l) || comment(l)) continue;
      if (unlessLine && unlessLine.test(l)) continue;
      const after = ls.slice(i, i + 1 + (rule.window ?? 0)).join("\n"), before = ls.slice(Math.max(0, i - (rule.windowBefore ?? 0)), i).join("\n");
      if (unless && unless.test(after)) continue;
      if (unlessBefore && unlessBefore.test(before)) continue;
      if (req && !req.test(after)) continue;
      if (reqBefore && !reqBefore.test(before)) continue;
      if (fn && !fn.test(enclosingName(ls, i))) continue;
      if (enclosing && !enclosing.test(enclosingDef(ls, i))) continue;
      if (corpus !== null) {
        const g = m.exec(l)?.[1];
        if (g && new RegExp(rule.unlessCorpus.replace(/^\(\?i\)/, "").replaceAll("$1", g.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "i").test(corpus)) continue;
      }
      if (rule.unlessCreatedHere) {
        const name = (/\bTABLE\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?(?:"?\w+"?\.)?"?(\w+)"?/i.exec(l) || /\bON\s+(?:"?\w+"?\.)?"?(\w+)"?\s*(?:USING\b|\()/i.exec(l))?.[1];
        if (name && new RegExp(`CREATE\\s+TABLE\\s+(IF\\s+NOT\\s+EXISTS\\s+)?("?\\w+"?\\.)?"?${name}"?[\\s(]`, "i").test(text)) continue;
        // SQLite's table rebuild: create a new table, copy, drop the old one, rename the new one into place.
        if (name && new RegExp(`RENAME\\s+TO\\s+"?${name}"?\\b`, "i").test(text)) continue;
      }
      const entry = inEntry ? inEntry.get(`${f}:${i + 1}`) : undefined;
      if (inEntry && !entry) continue;
      push(rule, { file: f, line: i + 1, quote: l.trim(), entry });
    }
  }
}

function entryRule(repo, rule, inv, push) {
  const lacks = re(rule.regionLacks), has = re(rule.regionHasRe), then = re(rule.thenRe), thenLacks = re(rule.thenLacks), path = re(rule.path), unlessFile = re(rule.unlessFile), unlessRepo = re(rule.unlessRepo);
  if (unlessRepo && repoHas(repo, unlessRepo)) return;
  for (const e of inv.entries) {
    if (rule.kinds && !rule.kinds.includes(e.kind)) continue;
    if (rule.methods && !rule.methods.includes(e.method)) continue;
    if (path && !path.test(e.path)) continue;
    if (unlessFile && unlessFile.test(repo.text(e.file))) continue;
    const lines = regionLines(repo, e).filter((l) => !comment(l.text || ""));
    const body = lines.map((l) => l.text).join("\n");
    if (lacks && lacks.test(body)) continue;
    let at = { file: e.file, line: e.line, quote: (repo.lines(e.file)[e.line - 1] || "").trim() };
    if (rule.countAtLeast) {
      const [k, n] = Object.entries(rule.countAtLeast)[0];
      if (e.effects[k].length < n) continue;
      const [file, line] = e.effects[k][n - 1].split(/:(?=\d+$)/);
      at = { file, line: +line, quote: (repo.lines(file)[+line - 1] || "").trim() };
    }
    if (rule.ordered) {
      const [a, b] = rule.ordered;
      const pos = (k) => e.effects[k].map((x) => lines.findIndex((l) => `${l.file}:${l.line}` === x)).filter((i) => i >= 0);
      const first = Math.min(...pos(a)), later = pos(b).filter((i) => i > first);
      if (!isFinite(first) || !later.length) continue;
      const l = lines[later[0]];
      at = { file: l.file, line: l.line, quote: l.text.trim() };
    }
    if (has) {
      const i = lines.findIndex((l) => has.test(l.text));
      if (i < 0) continue;
      if (then) {
        const j = lines.findIndex((l, k) => k > i && then.test(l.text) && !(thenLacks && thenLacks.test(l.text)));
        if (j < 0) continue;
        at = { file: lines[j].file, line: lines[j].line, quote: lines[j].text.trim() };
      } else at = { file: lines[i].file, line: lines[i].line, quote: lines[i].text.trim() };
    }
    push(rule, { ...at, entry: e.id });
  }
}

// Python: the def line that holds line i, by indentation, up to 500 lines above it.
function enclosingDef(ls, i) {
  let ind = /^\s*/.exec(ls[i])[0].length;
  for (let j = i - 1; j >= Math.max(0, i - 500) && ind > 0; j--) {
    const at = /^\s*/.exec(ls[j])[0].length;
    if (!ls[j].trim() || at >= ind) continue;
    if (/^\s*(async\s+)?def\s/.test(ls[j])) return ls[j];
    ind = at;
  }
  return "";
}

// The name of the function a line sits in: the nearest definition above it.
function enclosingName(ls, i) {
  for (let j = i; j >= Math.max(0, i - 120); j--) {
    const m = /(?:function\s+(\w+)|^\s*(?:public\s+|private\s+|protected\s+)?(?:static\s+)?(?:async\s+)?(\w+)\s*\([^)]*\)\s*(?::\s*[^{]+)?\{\s*$|(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?\(|def\s+(\w+)|func\s+(?:\([^)]*\)\s*)?(\w+))/.exec(ls[j]);
    const n = m && (m[1] || m[2] || m[3] || m[4] || m[5]);
    if (n && !/^(if|for|while|switch|catch|return)$/.test(n)) return n;
  }
  return "";
}

// catch blocks: JavaScript/TypeScript/Go-ish braces and Python except.
function catchRule(repo, rule, inv, push) {
  const has = re(rule.has), lacks = re(rule.lacks), after = re(rule.orAfter), fn = re(rule.fnName ? `(?i)${rule.fnName}` : null);
  for (const f of filesFor(repo, { files: "code" })) {
    const ls = repo.lines(f), py = f.endsWith(".py");
    for (let i = 0; i < ls.length; i++) {
      if (!(py ? /^\s*except\b/.test(ls[i]) : /\bcatch\s*(\([^)]*\))?\s*\{/.test(ls[i]))) continue;
      // Count braces from the catch itself: "} catch (e) {" closes the try first.
      // ponytail: 200 lines, so a file of unclosed catches stays linear; raise it if a real catch is longer.
      const near = ls.slice(i, i + 200);
      const end = i + (py ? blockEnd(near, 0, true) : blockEnd(near, 0, false, ls[i].slice(ls[i].search(/\bcatch\b/))));
      const block = ls.slice(i, Math.min(end + 1, i + 25));
      const body = block.join("\n");
      if (lacks && lacks.test(body)) continue;
      if (fn && !fn.test(enclosingName(ls, i))) continue;
      let k = block.findIndex((x) => has.test(x)), at = i + 1 + k;
      // Or: the catch only logs, and the code after it answers success.
      if (k < 0 && after && !/\b(return|throw|raise)\b/.test(body)) {
        const j = ls.slice(end + 1, end + 1 + 6).findIndex((x) => after.test(x));
        if (j < 0) continue;
        at = end + 2 + j;
      } else if (k < 0) continue;
      push(rule, { file: f, line: at, quote: (ls[at - 1] || "").trim() });
    }
  }
}

// A module-level Map (or object used as a map) that request code adds to and nothing trims.
function mapRule(repo, rule, inv, push) {
  for (const f of filesFor(repo, rule)) {
    const ls = repo.lines(f), text = ls.join("\n");
    for (let i = 0; i < ls.length; i++) {
      const m = /^(?:export\s+)?(?:const|let|var)\s+(\w+)\s*(?::\s*[^=]+)?=\s*new\s+Map\b/.exec(ls[i]);
      if (!m) continue;
      const n = m[1];
      if (!new RegExp(`\\b${n}\\.set\\(`).test(text)) continue;
      if (new RegExp(`\\b${n}\\.(delete|clear)\\(|\\b${n}\\.size\\s*[><]|\\b${n}\\s*=\\s*new\\s+Map`).test(text.replace(ls[i], ""))) continue;
      push({ ...rule, check: checkFor(rule, inv.targets, n) }, { file: f, line: i + 1, quote: ls[i].trim() });
    }
  }
}

export function scan(repo, inv, rules = loadRules()) {
  const leads = [], seen = new Set();
  const push = (rule, hit) => {
    // One lead per place: the same rule within three lines, or the same check on the same line, is one hit.
    const check = rule.check && rule.type === "map" ? rule.check : checkFor(rule, inv.targets);
    const at = (k, line) => `${k}|${hit.file}|${line}`;
    if (seen.has(at(check, hit.line)) || [-3, -2, -1, 0, 1, 2, 3].some((d) => seen.has(at(`rule:${rule.id}`, hit.line + d)))) return;
    seen.add(at(check, hit.line)).add(at(`rule:${rule.id}`, hit.line));
    leads.push({ rule: rule.id, check, problem: rule.problem, fix: rule.fix, ...hit, quote: hit.quote.slice(0, 160) });
  };
  for (const rule of rules) {
    if (rule.targets && !rule.targets.some((t) => inv.targets.includes(t))) continue;
    ({ line: lineRule, entry: entryRule, catch: catchRule, map: mapRule })[rule.type](repo, rule, inv, push);
  }
  leads.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.rule.localeCompare(b.rule));
  return leads.map((l, i) => ({ id: `L${i + 1}`, ...l }));
}

// Guard-matrix outliers become leads on access.sibling-guard.
// An entry a kept entry covers (a documented public route) is skipped.
export function guardLeads(repo, inv, matrix, start, kept = inv.kept) {
  return matrix.outliers.filter((o) => {
    const e = inv.entries.find((x) => x.id === o.id);
    return !kept.some((k) => k.verdict !== "not" && keptCovers(k, e.file, e.line));
  }).map((o, i) => {
    const e = inv.entries.find((x) => x.id === o.id);
    return { id: `L${start + i}`, rule: "sibling-guard", check: "access.sibling-guard", file: e.file, line: e.line, quote: (repo.lines(e.file)[e.line - 1] || "").trim().slice(0, 160), entry: e.id,
      problem: `${e.method} ${e.path} lacks ${o.guard}, which ${o.carried} of ${o.of} ${o.cls} routes in ${o.scope} carry (such as ${o.siblings.join(", ")}).`,
      fix: `Apply ${o.guard} to this route, or document why it is public.`, guard: o.guard };
  });
}

export { MUTATING };

// Every lead the engine raises before the model reads anything: rule leads, then guard-matrix outliers
// for the named guard identifiers (the candidates when none are named yet).
export function allLeads(repo, inv, guards = inv.guards.map((g) => g.name), kept = inv.kept) {
  const leads = scan(repo, inv);
  const matrix = guardMatrix(repo, inv.entries, guards);
  return { leads: [...leads, ...guardLeads(repo, inv, matrix, leads.length + 1, kept)], matrix };
}
