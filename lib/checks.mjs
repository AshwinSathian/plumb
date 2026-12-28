// The check catalogue: one line per check in references/checks/<step>.md, plus `lookup` and `brief`.
// A check line:
//   - `effects.outbound-timeout` [all] [max Major] [Research] [code] Rule. Breaks: … Except: … Source: references/effects.md "Timeouts"
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const STEPS = ["surface", "contract", "access", "data", "effects", "failure", "redteam"];
export const IMPACTS = ["Blocker", "Major", "Minor", "Polish"];
export const BASES = ["Spec", "Platform", "Security", "House", "Research", "Guide", "Draft", "Taste"];
// The most a basis allows, whatever the check says. Spec, Platform, Security and Research rest on a
// published source and are capped only by the check and the proof.
export const BASIS_CAP = { House: "Major", Guide: "Minor", Draft: "Polish", Taste: "Minor" };
export const TARGETS = ["all", "http", "openapi", "node", "python", "go", "workers", "d1", "durable-objects", "postgres", "sqlite", "mongo", "queue", "supabase", "payments", "llm", "container", "ci", "email"];
// owner: a setting no repository shows (a spend cap, a rollback button, a restore drill). Listed for the
// owner in the report instead of as "not checked".
export const NEEDS = ["code", "spec", "schema", "live", "diff", "scale", "owner"];
const LINE = /^- `([a-z0-9-]+)\.([a-z0-9-]+)` \[([^\]]+)\] \[max ([A-Za-z]+)\] \[([A-Za-z]+)\] \[([^\]]+)\] (.+)$/;
const list = (s) => s.split(",").map((x) => x.trim()).filter(Boolean);

export const lower = (a, b) => (IMPACTS.indexOf(a) >= IMPACTS.indexOf(b) ? a : b);

export function parseChecks(text, file = "") {
  const checks = [], errors = [];
  text.split("\n").forEach((raw, i) => {
    const line = raw.trimEnd();
    if (!line.startsWith("- `")) return;
    const m = LINE.exec(line);
    if (!m) return errors.push(`${file}:${i + 1}: not a check line (id, [targets], [max Impact], [Basis], [needs], rule)`);
    const [, step, slug, targets, max, basis, needs, rest] = m;
    const at = rest.lastIndexOf(" Source: ");
    const body = (at < 0 ? rest : rest.slice(0, at)).trim();
    const part = (k) => (new RegExp(`${k}: (.*?)(?= (?:Breaks|Except): |$)`).exec(body)?.[1] || "").trim();
    const c = { id: `${step}.${slug}`, step, targets: list(targets), max, basis, needs: list(needs),
      rule: body.split(/ (?:Breaks|Except): /)[0].trim(), breaks: part("Breaks"), except: part("Except"),
      text: body, source: at < 0 ? "" : rest.slice(at + 9).trim(), file, line: i + 1 };
    const bad = [!STEPS.includes(step) && `step "${step}"`, c.targets.some((t) => !TARGETS.includes(t)) && `targets "${targets}"`,
      !IMPACTS.includes(max) && `impact "${max}"`, !BASES.includes(basis) && `basis "${basis}"`,
      c.needs.some((n) => !NEEDS.includes(n)) && `needs "${needs}"`, !c.source && "no Source:",
      !c.breaks && "no Breaks:"].filter(Boolean);
    if (bad.length) errors.push(`${file}:${i + 1}: ${c.id}: ${bad.join(", ")}`);
    else checks.push(c);
  });
  return { checks, errors };
}

export const CHECKS_DIR = process.env.PLUMB_CHECKS_DIR || join(ROOT, "references", "checks");
const cache = new Map();
export function loadChecks(dir = CHECKS_DIR) {
  if (cache.has(dir)) return cache.get(dir);
  const out = { byId: new Map(), errors: [], intros: new Map() };
  if (existsSync(dir))
    for (const f of readdirSync(dir).filter((f) => f.endsWith(".md")).sort()) {
      const text = readFileSync(join(dir, f), "utf8");
      const { checks, errors } = parseChecks(text, relative(ROOT, join(dir, f)));
      // The prose under the title: what the step judges and its restraint line.
      const intro = text.split("\n- `")[0].split("\n").filter((l) => l.trim() && !l.startsWith("#")).join(" ").trim();
      if (intro) out.intros.set(f.replace(/\.md$/, ""), intro);
      out.errors.push(...errors);
      for (const c of checks) {
        if (out.byId.has(c.id)) out.errors.push(`${c.file}:${c.line}: duplicate id ${c.id}`);
        else out.byId.set(c.id, c);
      }
    }
  cache.set(dir, out);
  return out;
}

// A check applies when one of its targets is on the repo's target list, and a `scale` check only when
// the profile says the system runs at scale.
export const applies = (c, targets, profile = {}) =>
  (c.targets.includes("all") || c.targets.some((t) => targets.includes(t))) && (!c.needs.includes("scale") || profile.scale === true);
export const checksFor = (all, step, targets, profile) => [...all.byId.values()].filter((c) => c.step === step && applies(c, targets, profile));

export function distance(a, b) {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[b.length];
}
export const nearest = (id, ids, n = 3) => [...ids].map((x) => [x, Math.min(distance(id, x), distance(id, x.split(".")[1] || x) + 1)]).sort((a, b) => a[1] - b[1]).slice(0, n).map((x) => x[0]);

// ---- lookup: the reference sections that best match a check id or a few words ----
const STOP = new Set("a an and are as at be by do does for from how i in is it of on or the to what when where which with my this that should".split(" "));
export const words = (s) => String(s).toLowerCase().match(/[a-z0-9][a-z0-9-]*/g)?.filter((w) => !STOP.has(w) && w.length > 1).map((w) => w.replace(/(ies|es|s)$/, (m) => (m === "ies" ? "y" : ""))) || [];

let sections = null;
export function allSections(root = join(ROOT, "references")) {
  if (sections && sections.root === root) return sections.list;
  const list = [];
  for (const f of readdirSync(root).filter((f) => f.endsWith(".md")).sort()) {
    let cur = null;
    for (const line of readFileSync(join(root, f), "utf8").split("\n")) {
      const h = /^(#{1,3}) (.+)$/.exec(line);
      if (h) { cur = { file: `references/${f}`, heading: h[2].trim(), level: h[1].length, body: [] }; list.push(cur); }
      else if (cur) cur.body.push(line);
    }
  }
  for (const s of list) { s.text = s.body.join("\n").trim(); s.hw = new Set(words(s.heading)); s.bw = new Set(words(s.text)); }
  sections = { root, list };
  return list;
}

// Source: one or more `references/x.md "Heading"` pairs joined by "; ".
export const sourcePairs = (source) => [...String(source).matchAll(/(references\/[\w/.-]+\.md)\s+"([^"]+)"/g)].map((m) => ({ file: m[1], heading: m[2] }));

export function lookup(query, budget = 6000) {
  // A full id (failure.swallowed-catch), its slug alone, or a report finding id (swallowed-catch-1a2b3c4d5e).
  const all = loadChecks().byId, key = String(query).trim().replace(/^`|`$/g, "").replace(/-[0-9a-f]{10}$/, "");
  const c = all.get(key) || (key.includes(".") ? null : [...all.values()].find((x) => x.id.split(".")[1] === key));
  if (c) {
    const head = `${c.id} [${c.targets.join(", ")}] [max ${c.max}] [${c.basis}] [${c.needs.join(", ")}]\n${c.text}\nSource: ${c.source}`;
    const secs = sourcePairs(c.source).map((p) => allSections().find((x) => x.file === p.file && x.heading === p.heading)).filter(Boolean);
    let out = head;
    for (const sec of secs) {
      const per = Math.floor((budget - head.length) / secs.length) - 60;
      out += `\n\n## ${sec.heading} (${sec.file})\n${sec.text.length > per ? sec.text.slice(0, Math.max(per, 200)) + `\n[cut: more in ${sec.file}]` : sec.text}`;
    }
    return out;
  }
  const q = [...new Set(words(query))];
  if (!q.length) return "Give a check id or a few words to look up, such as: idempotency key, webhook signature, migration lock.";
  const exact = String(query).trim().toLowerCase();
  const scored = allSections().filter((s) => !s.file.startsWith("references/checks/")).map((s) => ({ s, score: (s.heading.toLowerCase() === exact ? 20 : 0) + q.reduce((n, w) => n + (s.hw.has(w) ? 3 : 0) + (s.bw.has(w) ? 1 : 0), 0) }))
    .filter((x) => x.score > 0 && x.s.text).sort((a, b) => b.score - a.score);
  if (!scored.length) return `Nothing in references/ matches "${query}". Try other words.`;
  const top = scored.filter((x) => x.score >= scored[0].score * 0.6).slice(0, 3);
  const per = Math.floor(budget / top.length);
  return top.map(({ s }) => `## ${s.heading} (${s.file})\n${s.text.length > per ? s.text.slice(0, per - 40) + `\n[cut: more in ${s.file}]` : s.text}`).join("\n\n");
}

// What people build, and the words the checks for it use.
const BUILDS = [
  ["webhook receiver callback", "webhook signature hmac replay dedupe idempotent consumer"],
  ["payment charge checkout order transfer refund", "idempotency key money retry transaction check-then-act"],
  ["list index search feed export", "pagination limit cursor unbounded query n+1 page size"],
  ["login signup register reset password otp auth session", "rate limit password hash token jwt cookie enumeration lockout"],
  ["upload file attachment avatar", "upload size bound memory storage"],
  ["migration schema column table index", "migration lock expand contract constraint not null index concurrently"],
  ["job cron queue worker consumer scheduled", "consumer dedupe job overlap watermark retry dead-letter idempotent"],
  ["email notification send", "dual write outbox waituntil timeout retry idempotent slow request"],
  ["proxy fetch import url preview", "ssrf timeout redirect private address"],
  ["admin tenant organisation organization team", "tenant scope guard admin object authorization"],
  ["cache", "cache key tenant ttl unbounded map"],
  ["durable object worker edge", "waituntil durable object isolate global state key growth"],
  ["subscription billing stripe paddle plan pricing", "price server fulfil webhook payment status idempotency signature"],
  ["ai llm model chat completion summary agent prompt openai anthropic", "model quota caller token tool loop input bounded cost"],
  ["supabase rls policy table", "row level security policy publishable key secret browser"],
  ["deploy ci pipeline release rollback", "deploy reset database data loss rollback migration expand"],
  ["ci workflow github action pipeline", "workflow pull request untrusted script secret"],
  ["docker dockerfile container image compose server vps terraform", "image user root port database open ssh sigterm shutdown logs size"],
  ["file path download static folder archive zip image", "file path folder dotfiles bucket private signed link"],
  ["redirect login oauth callback next return", "redirect target allowed origins"],
  ["logout signout reset forgot invite magic account", "session end server token expires once account exists"],
  ["agent tool mcp assistant", "tool outside content person approves shell"],
  ["sql search sort filter report query", "bound parameter query column sort"],
  ["comment bio profile html markdown page", "html sanitizer framing"],
  ["websocket socket realtime cors", "websocket upgrade origin credentials"],
].map(([k, v]) => [new Set(words(k)), words(v)]);

// With no repo to read, every target applies: a brief is for code not written yet.
export function brief(query, targets = TARGETS, budget = 6000) {
  const asked = words(query);
  if (!asked.length) return "Name what you are about to build, such as: webhook receiver, payment endpoint, list endpoint, migration.";
  const q = [...new Set([...asked, ...BUILDS.filter(([k]) => asked.some((w) => k.has(w))).flatMap(([, v]) => v)])];
  const scored = [...loadChecks().byId.values()].filter((c) => applies(c, [...targets, "all"], { scale: true })).map((c) => {
    const head = new Set([...words(c.id.split(".")[1].replace(/-/g, " ")), ...words(c.rule)]), tail = new Set(words(`${c.breaks} ${c.except}`));
    return { c, score: q.reduce((n, w) => n + (head.has(w) ? 3 : tail.has(w) ? 1 : 0), 0) };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || IMPACTS.indexOf(a.c.max) - IMPACTS.indexOf(b.c.max));
  if (!scored.length) return `No check mentions "${query}". Try other words, or plumb lookup <words>.`;
  const out = [`Get these right while building ${query}. Each line: the rule, how it breaks, the check id (plumb lookup <id> gives its source).`];
  let used = out[0].length, left = 0;
  for (const { c } of scored) {
    const line = `- ${c.rule} Avoid: ${c.breaks} [${c.id}]`;
    if (out.length > 8 && used + line.length > budget) { left++; continue; }
    out.push(line); used += line.length + 1;
  }
  if (left) out.push(`[${left} more check${left > 1 ? "s" : ""} match; use more specific words]`);
  return out.join("\n");
}
