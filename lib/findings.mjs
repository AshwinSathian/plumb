// Validates what the model submits, grades it, merges findings that share a cause, and gives each a
// stable id. The model cites a check and shows where; the engine fills Basis and caps Impact.
//
// Caps (the lowest wins):
//   the check's own [max …]; the Basis cap (House Major, Guide Minor, Draft Polish, Taste Minor);
//   the Proof cap (Pattern Major, Absent Major, Traced Major with one hop, Blocker with two or more).
// Refused outright: an unknown check id, a `where` or trace hop that does not resolve to a file and line
// whose text holds the quote, hedged or generic wording, a Major or Blocker with no scenario, a location a
// kept entry covers (unless the finding names the entry and says why it does not apply), and an Absent
// claim whose searched terms occur in the code.
import { createHash } from "node:crypto";
import { IMPACTS, BASIS_CAP, lower, nearest } from "./checks.mjs";
import { keptCovers } from "./inventory.mjs";

export const PROOFS = ["Proven", "Traced", "Pattern", "Absent"];
const PROOF_CAP = { Pattern: "Major", Absent: "Major" };

const HEDGE = /\b(could potentially|may potentially|might potentially|may lead to|might lead to|could lead to|could possibly|possibly|perhaps|maybe|it is possible that|consider(ing)? (adding|using|whether)|may want to|might want to|you (may|might|could) want|it would be (nice|good|better)|try to)\b/i;
const GENERIC = /\b(follow(ing)? best practices|improve (the )?(security|reliability|robustness|error handling|code quality|performance)|make (it|this|the code) (more )?(robust|secure|resilient|better)|add (proper|better|more) (error handling|validation|logging)|harden (the|this) (api|endpoint|code)|is not production[- ]ready)\b/i;
const ALIASES = { location: "where", file: "where", at: "where", site: "where", issue: "problem", description: "problem", finding: "problem", title: "problem",
  recommendation: "fix", remediation: "fix", suggestion: "fix", severity: "impact", rule: "check", check_id: "check", checkId: "check", snippet: "quote", code: "quote",
  repro: "scenario", reproduction: "scenario", exploit: "scenario", path: "trace", hops: "trace", search: "searched", searches: "searched", kept_entry: "kept_override", keptOverride: "kept_override" };
const IMPACT_WORDS = { blocker: "Blocker", critical: "Blocker", major: "Major", high: "Major", serious: "Major", severe: "Major", minor: "Minor", medium: "Minor", moderate: "Minor", polish: "Polish", low: "Polish", trivial: "Polish", info: "Polish" };

export const hash = (s) => createHash("sha256").update(s).digest("hex").slice(0, 10);
const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
export const clip = (s, n) => { s = squash(s); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

// "path:line" or "path:line-line" (also "path#L12"), resolved inside the repo.
export function resolveWhere(repo, where) {
  const m = /^(.+?)(?::|#L)(\d+)(?:-L?(\d+))?$/.exec(squash(where).replace(/^`|`$/g, ""));
  if (!m) return { error: `"${clip(where, 60)}" is not path:line` };
  const file = repo.rel(m[1]);
  if (!file) return { error: `${clip(m[1], 60)} is not a file in the repo` };
  const line = +m[2], end = m[3] ? Math.max(+m[3], line) : line, n = repo.rawLines(file).length;
  if (line < 1 || line > n) return { error: `${file} has ${n} lines, not ${line}` };
  return { file, line, end: Math.min(end, n) };
}

// The quote must sit within three lines of the cited line (models count lines loosely), whitespace ignored.
export function quoteNear(repo, at, quote, slack = 3) {
  const q = squash(quote).replace(/^[`'"]|[`'"]$/g, "");
  if (q.length < 8) return { error: "quote: copy at least 8 characters of the line exactly as the code has them" };
  const ls = repo.rawLines(at.file);
  const a = Math.max(1, at.line - slack), b = Math.min(ls.length, at.end + slack);
  for (let i = a; i <= b; i++) if (squash(ls[i - 1]).includes(q)) return { line: i };
  // A quote spanning lines.
  const joined = squash(ls.slice(a - 1, b).join(" "));
  if (joined.includes(q)) return { line: at.line };
  return { error: `quote "${clip(q, 50)}" is not at ${at.file}:${at.line} (±${slack}). Lines ${a}-${b} read: ${ls.slice(at.line - 1, at.line + 1).map((l) => `"${clip(l, 60)}"`).join(", ")}` };
}

function normalise(raw) {
  const f = {};
  for (const [k, v] of Object.entries(raw || {})) f[ALIASES[k] || k] = v;
  if (typeof f.trace === "string") f.trace = f.trace.split(/\s*(?:->|→|;|\n)\s*/).filter(Boolean);
  if (typeof f.searched === "string") f.searched = f.searched.split(/\s*[,;|]\s*/).filter(Boolean);
  f.impact = IMPACT_WORDS[String(f.impact ?? "").toLowerCase().trim()] || f.impact;
  const p = String(f.proof ?? "").trim().toLowerCase();
  f.proof = PROOFS.find((x) => x.toLowerCase() === p) || (f.searched ? "Absent" : f.trace?.length ? "Traced" : "Pattern");
  return f;
}

// ctx: { repo, checks (Map id -> check), leads, kept, step }
export function validateFinding(raw, ctx, label = "finding") {
  const f = normalise(raw), notes = [];
  const err = (e) => ({ error: `${label}: ${e}` });
  const c = ctx.checks.get(String(f.check ?? "").trim());
  if (!c) return err(`check "${clip(f.check, 40)}" does not exist${f.check ? `; nearest: ${nearest(String(f.check), ctx.checks.keys()).join(", ")}` : ". Cite a check id from the packet"}`);
  for (const k of ["where", "problem", "fix", "impact"]) if (!squash(f[k])) return err(`${k} is missing`);
  if (!IMPACTS.includes(f.impact)) return err(`impact "${f.impact}" is not one of ${IMPACTS.join(", ")}`);
  for (const k of ["problem", "fix", "scenario"]) {
    const v = squash(f[k]);
    const h = HEDGE.exec(v); if (h) return err(`${k} hedges with "${h[0]}". State what happens as a fact, or drop the finding`);
    const g = GENERIC.exec(v); if (g) return err(`${k}: "${g[0]}" would fit any codebase. Name the handler, the input and the outcome`);
  }
  const at = resolveWhere(ctx.repo, f.where);
  if (at.error) return err(`where: ${at.error}`);
  const q = quoteNear(ctx.repo, at, f.quote);
  if (q.error) return err(q.error);
  at.line = q.line;
  if (IMPACTS.indexOf(f.impact) <= 1 && squash(f.scenario).length < 30)
    return err(`a ${f.impact} needs a scenario: the request or sequence of events, and the wrong outcome (30 characters or more)`);

  // Proof.
  let trace = [];
  if (f.proof === "Traced") {
    if (!Array.isArray(f.trace) || !f.trace.length) return err("Proof Traced needs trace: a list of hops, each \"path:line quote\" or {where, quote}, from the entry point to the sink");
    for (const [i, h] of f.trace.entries()) {
      const hop = typeof h === "string" ? (/^(\S+:\d+(?:-\d+)?)\s+(.+)$/.exec(h.trim()) || [null, h.trim(), ""]).slice(1) : [h.where, h.quote];
      const r = resolveWhere(ctx.repo, hop[0]);
      if (r.error) return err(`trace hop ${i + 1}: ${r.error}`);
      const qq = quoteNear(ctx.repo, r, hop[1]);
      if (qq.error) return err(`trace hop ${i + 1}: ${qq.error}`);
      trace.push(`${r.file}:${qq.line}`);
    }
  }
  if (f.proof === "Proven") {
    const ev = squash(f.evidence);
    const m = /\bM\d+\b/.exec(ev);
    if (m && !ctx.measured?.some((x) => x.id === m[0])) return err(`evidence cites ${m[0]}, which is not a measured result in this run`);
    if (!m && ev.length < 20) return err("Proof Proven needs evidence: a measured result (M id), a live probe, a failing test or a query plan, named so the owner can rerun it");
  }
  if (f.proof === "Absent") {
    const terms = (Array.isArray(f.searched) ? f.searched : []).map(squash).filter((t) => t.length >= 3);
    if (terms.length < 2) return err("Proof Absent needs searched: two or more identifiers or words you looked for (for example rateLimit, limiter, 429)");
    for (const t of terms) {
      const hits = ctx.repo.grep(new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), { max: 3 }).filter((h) => !/(^|\/)(test|tests|__tests__|e2e)\//.test(h.file));
      if (hits.length) return err(`Absent, but "${t}" occurs at ${hits.map((h) => `${h.file}:${h.line}`).join(", ")}. Read it: if it is the control, drop the finding; if it does not cover this case, submit Proof Pattern with that reason`);
    }
    f.searched = terms;
  }

  // Kept entries.
  const kept = (ctx.kept || []).filter((k) => k.verdict !== "not" && keptCovers(k, at.file, at.line));
  if (kept.length) {
    const o = f.kept_override || {};
    const id = typeof o === "string" ? (/K\d+/.exec(o) || [])[0] : o.id;
    const why = typeof o === "string" ? o.replace(/K\d+[:\s-]*/, "") : o.why;
    if (!kept.some((k) => k.id === id) || squash(why).length < 20)
      return err(`${at.file}:${at.line} is covered by ${kept.map((k) => `${k.id} ("${clip(k.text, 70)}", ${k.file}:${k.line})`).join("; ")}. Drop the finding, or add kept_override {id, why} saying why that tradeoff does not cover this case`);
    notes.push(`overrides ${id}`);
  }

  if (f.lead && !(ctx.leads || []).some((l) => l.id === f.lead)) return err(`lead ${f.lead} does not exist`);

  // Impact caps.
  let impact = f.impact;
  const caps = [[c.max, `check ${c.id} allows at most ${c.max}`], [BASIS_CAP[c.basis], `Basis ${c.basis} allows at most ${BASIS_CAP[c.basis]}`],
    [f.proof === "Traced" && trace.length < 2 ? "Major" : PROOF_CAP[f.proof], f.proof === "Traced" ? "Traced with one hop allows at most Major" : `Proof ${f.proof} allows at most ${PROOF_CAP[f.proof]}`]];
  for (const [cap, why] of caps) if (cap && lower(impact, cap) !== impact) { impact = cap; notes.push(`lowered to ${cap}: ${why}`); }

  return { finding: { check: c.id, step: c.step, basis: c.basis, proof: f.proof, impact, asked: f.impact !== impact ? f.impact : undefined,
    file: at.file, line: at.line, quote: clip(f.quote, 160), ctx: contextOf(ctx.repo.rawLines(at.file), at.line), problem: clip(f.problem, 600), fix: clip(f.fix, 600), scenario: f.scenario ? clip(f.scenario, 600) : undefined,
    trace: trace.length ? trace : undefined, searched: f.proof === "Absent" ? f.searched : undefined, evidence: f.evidence ? clip(f.evidence, 300) : undefined,
    cause: f.cause ? clip(f.cause, 80).toLowerCase() : undefined, lead: f.lead, kept_override: notes.some((n) => n.startsWith("overrides")) ? f.kept_override : undefined }, notes };
}

// Same check and cause: one row, many locations. With no cause, the id comes from the check, the file and
// the quoted text (not the line), so moving code does not make a new finding.
export function keyOf(f) { return f.cause ? `${f.check}|cause|${f.cause}` : `${f.check}|${f.file}|${squash(f.quote).toLowerCase()}`; }
export function addFinding(list, f) {
  const key = keyOf(f), id = `${f.check.split(".")[1]}-${hash(key)}`;
  const old = list.find((x) => x.id === id);
  const loc = { file: f.file, line: f.line, quote: f.quote, ctx: f.ctx };
  if (!old) { list.push({ id, ...f, locations: [loc] }); return { id, merged: false }; }
  if (!old.locations.some((l) => l.file === loc.file && l.line === loc.line)) old.locations.push(loc);
  if (IMPACTS.indexOf(f.impact) < IMPACTS.indexOf(old.impact)) Object.assign(old, { impact: f.impact, proof: f.proof, scenario: f.scenario || old.scenario, trace: f.trace || old.trace });
  return { id, merged: true };
}

// The code around a location, whitespace ignored: three lines before the cited line, the statement it
// opens (until its brackets close, at most 30 lines), and three lines after. A fix usually adds or changes
// a line inside or next to the quoted call, so the quote alone cannot say whether the code changed.
// ponytail: strings are stripped before counting brackets, regex literals are not; a regex with an
// unbalanced bracket widens the span to the 30-line cap, which only makes "fixed" more likely.
export function contextOf(lines, line) {
  let end = line - 1, depth = 0;
  for (let j = line - 1; j < Math.min(lines.length, line + 29); j++) {
    for (const ch of String(lines[j]).replace(/(["'`])(?:\\.|(?!\1).)*\1/g, "")) depth += "([{".includes(ch) ? 1 : ")]}".includes(ch) ? -1 : 0;
    end = j;
    if (depth <= 0) break;
  }
  return hash(lines.slice(Math.max(0, line - 4), end + 4).map(squash).join("\n"));
}

// A baseline finding missing from this run is fixed unless the code around every location it cited is
// still there unchanged (found by its quote, so moved code counts). Then the review missed or rejected it,
// and it is listed as unchanged instead. Baselines written before 1.2 carry no context and count as fixed.
export function diff(current, baseline, repo) {
  const old = new Map((baseline?.findings || []).map((f) => [f.id, f]));
  const now = new Set(current.map((f) => f.id));
  const gone = [...old.values()].filter((f) => !now.has(f.id));
  const same = (l) => {
    if (!l.ctx || !l.quote || !repo?.has(l.file)) return false;
    // Quotes over 160 characters were stored clipped with a trailing ellipsis.
    const ls = repo.rawLines(l.file), q = squash(l.quote).replace(/…$/, "");
    return ls.some((x, i) => squash(x).includes(q) && contextOf(ls, i + 1) === l.ctx);
  };
  const still = (f) => (f.locations || []).length > 0 && f.locations.every(same);
  return { new: current.filter((f) => !old.has(f.id)), still: current.filter((f) => old.has(f.id)), fixed: gone.filter((f) => !still(f)), unchanged: gone.filter(still) };
}

// Repo text going into markdown: control and bidi characters removed, one line, capped, and every ASCII
// punctuation character escaped so it cannot open a link, heading, table cell or HTML.
const CTRL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g;
export const flat = (s, cap = 300) => clip(String(s ?? "").replace(CTRL, " "), cap);
// Escapes only what can open markdown or HTML syntax (emphasis, code, links, images, tables, headings,
// tags) and breaks bare URLs so repo text cannot become a link in the report.
export const mdEscape = (s, cap = 300) => flat(s, cap).replace(/[\\`*_[\]<>|#!~]/g, (c) => `\\${c}`).replace(/:\/\//g, ":\\/\\/").replace(/\bwww\./gi, (m) => m.replace(".", "\\."));
export const mdCode = (s, cap = 160) => "`" + flat(s, cap).replace(/`/g, "'").replace(/\|/g, "\\|") + "`";
// Repo text going into a packet for the model: inside <repo-data>, a closing tag defused.
export const data = (s, n = 160) => flat(s, n).replace(/<\/?repo-data/gi, "‹repo-data");

// Secrets: type, place and the last four characters only.
export const redact = (s) => { s = String(s ?? ""); return s.length <= 4 ? "****" : `…${s.slice(-4)}`; };
