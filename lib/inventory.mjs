// Builds the inventory: every entry point (route, server action, consumer, cron, webhook, Durable Object
// handler) with its file, line, the lines it covers, its guards and its effects; plus the repo's targets,
// spec files, migrations, documents and kept-on-purpose candidates. Line patterns, not a parser: the
// model completes what this misses in the surface step, and the engine checks each addition.
import { isCode, isTest, lang } from "./files.mjs";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
export const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE", "ANY"]);

// ---------- targets ----------
export function detectTargets(repo) {
  const t = new Set(["all"]);
  const stack = new Set();
  const pkgs = repo.files.filter((f) => f.endsWith("package.json"));
  const deps = new Set();
  for (const p of pkgs) {
    try { const j = JSON.parse(repo.text(p)); for (const k of ["dependencies", "devDependencies", "peerDependencies"]) for (const d of Object.keys(j[k] || {})) deps.add(d); } catch {}
  }
  if (pkgs.length || repo.files.some((f) => /\.(m?[jt]s|tsx?)$/.test(f))) t.add("node");
  if (repo.files.some((f) => f.endsWith(".py"))) t.add("python");
  if (repo.files.some((f) => f.endsWith(".go"))) t.add("go");
  const wrangler = repo.files.filter((f) => /(^|\/)wrangler\.(toml|jsonc?)$/.test(f)).map((f) => repo.text(f)).join("\n");
  if (wrangler || deps.has("wrangler") || deps.has("@cloudflare/workers-types")) { t.add("workers"); stack.add("Cloudflare Workers"); }
  if (/d1_databases/.test(wrangler)) { t.add("d1"); stack.add("D1"); }
  if (/durable_objects/.test(wrangler) || repo.grep(/extends DurableObject\b|implements DurableObject\b/, { max: 1 }).length) { t.add("durable-objects"); stack.add("Durable Objects"); }
  if (/queues/.test(wrangler) || ["bullmq", "bull", "@aws-sdk/client-sqs", "amqplib", "kafkajs", "pg-boss", "graphile-worker"].some((d) => deps.has(d))) t.add("queue");
  if (["pg", "postgres", "@neondatabase/serverless", "pg-promise", "slonik", "@vercel/postgres"].some((d) => deps.has(d)) || repo.files.some((f) => f.endsWith(".prisma") && /provider\s*=\s*"postgresql"/.test(repo.text(f))) || repo.grep(/dialect:\s*["']postgres|pgTable\(|from ["']pg["']|psycopg|asyncpg|lib\/pq|jackc\/pgx/, { max: 1 }).length) { t.add("postgres"); stack.add("Postgres"); }
  if (["better-sqlite3", "sqlite3", "@libsql/client"].some((d) => deps.has(d)) || repo.grep(/node:sqlite|sqlite3\.connect|aiosqlite/, { max: 1 }).length) { t.add("sqlite"); stack.add("SQLite"); }
  if (["mongoose", "mongodb"].some((d) => deps.has(d)) || repo.grep(/pymongo|motor\.motor_asyncio|go\.mongodb\.org/, { max: 1 }).length) { t.add("mongo"); stack.add("MongoDB"); }
  if (["@supabase/supabase-js", "@supabase/ssr"].some((d) => deps.has(d)) || repo.files.some((f) => /(^|\/)supabase\/(config\.toml|migrations\/)/.test(f))) { t.add("supabase"); t.add("postgres"); stack.add("Supabase"); stack.add("Postgres"); }
  const py = repo.files.filter((f) => /(requirements.*\.txt|pyproject\.toml)$/.test(f)).map((f) => repo.text(f)).join("\n").toLowerCase();
  if (["stripe", "@paddle/paddle-node-sdk", "razorpay", "@lemonsqueezy/lemonsqueezy.js"].some((d) => deps.has(d)) || /^[ \t]*(stripe|razorpay)\b/m.test(py)) { t.add("payments"); stack.add("payments"); }
  if (["openai", "@anthropic-ai/sdk", "ai", "@google/genai", "@google/generative-ai", "@mistralai/mistralai", "cohere-ai", "groq-sdk"].some((d) => deps.has(d)) || [...deps].some((d) => d.startsWith("@ai-sdk/")) || /^[ \t]*(openai|anthropic|google-genai|litellm|langchain)\b/m.test(py)) { t.add("llm"); stack.add("model APIs"); }
  if (repo.files.some((f) => /(^|\/)([^/]*Dockerfile[^/]*|Containerfile|(docker-)?compose[^/]*\.ya?ml)$/.test(f))) { t.add("container"); stack.add("containers"); }
  if (repo.files.some((f) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f))) { t.add("ci"); stack.add("GitHub Actions"); }
  if (["resend", "nodemailer", "@sendgrid/mail", "postmark", "mailgun.js", "@aws-sdk/client-ses", "@aws-sdk/client-sesv2"].some((d) => deps.has(d)) || /^[ \t]*(resend|sendgrid|postmarker|django-anymail|fastapi-mail)\b/m.test(py) || repo.grep(/api\.(resend|sendgrid|postmarkapp|mailgun)\.(com|net)|\bsmtplib\b|"net\/smtp"/, { max: 1, tests: false }).length) { t.add("email"); stack.add("email"); }
  for (const [d, name] of [["next", "Next.js"], ["express", "Express"], ["hono", "Hono"], ["fastify", "Fastify"], ["@nestjs/core", "NestJS"], ["astro", "Astro"], ["@sveltejs/kit", "SvelteKit"], ["koa", "Koa"], ["drizzle-orm", "Drizzle"], ["@prisma/client", "Prisma"], ["mongoose", "Mongoose"], ["bullmq", "BullMQ"]]) if (deps.has(d)) stack.add(name);
  for (const [d, name] of [["fastapi", "FastAPI"], ["starlette", "Starlette"], ["flask", "Flask"], ["django", "Django"]]) if (py.includes(d)) stack.add(name);
  return { targets: [...t], stack: [...stack], deps, platforms: platformsOf(repo, deps) };
}

// Hosts and paid providers whose settings (spend caps, rollback, backups) live in a dashboard, not the repo.
// Named in the owner checklist so the owner knows which consoles to open.
export function platformsOf(repo, deps) {
  const has = (re) => repo.files.some((f) => re.test(f));
  const dep = (...ds) => ds.some((d) => deps.has(d) || [...deps].some((x) => x.startsWith(d + "/")));
  return [
    ["Vercel", has(/(^|\/)vercel\.json$/) || dep("@vercel")],
    ["Cloudflare", has(/(^|\/)wrangler\.(toml|jsonc?)$/) || dep("wrangler")],
    ["Netlify", has(/(^|\/)netlify\.toml$/)],
    ["Render", has(/(^|\/)render\.ya?ml$/)],
    ["Railway", has(/(^|\/)railway\.(json|toml)$/)],
    ["Fly.io", has(/(^|\/)fly\.toml$/)],
    ["AWS", has(/(^|\/)(serverless\.ya?ml|template\.ya?ml|cdk\.json|samconfig\.toml)$/) || dep("@aws-sdk", "aws-cdk-lib")],
    ["Supabase", has(/(^|\/)supabase\/(config\.toml|migrations\/)/) || dep("@supabase/supabase-js", "@supabase/ssr")],
    ["Neon", dep("@neondatabase/serverless")],
    ["Stripe", dep("stripe")],
    ["OpenAI", dep("openai", "@ai-sdk/openai")],
    ["Anthropic", dep("@anthropic-ai/sdk", "@ai-sdk/anthropic")],
    ["Google AI", dep("@google/genai", "@google/generative-ai", "@ai-sdk/google")],
  ].filter(([, on]) => on).map(([n]) => n);
}

// ---------- entry points ----------
const normPath = (p) => ("/" + String(p).replace(/^\/+/, "")).replace(/\[\.\.\.(\w+)\]|\[\[\.\.\.(\w+)\]\]/g, "{$1$2*}").replace(/\[(\w+)\]/g, "{$1}").replace(/:(\w+)/g, "{$1}").replace(/<(?:\w+:)?(\w+)>/g, "{$1}").replace(/\/+$/, "") || "/";
export const pathKey = (p) => normPath(p).replace(/\{[^}]*\}/g, "{}").toLowerCase();

function fileRoute(rel) {
  let m = /(?:^|\/)app\/(.*?)\/?route\.[cm]?[jt]sx?$/.exec(rel);
  if (m && !/(^|\/)pages\//.test(rel)) return normPath(m[1].split("/").filter((s) => !/^\(.*\)$/.test(s) && !s.startsWith("@")).join("/"));
  m = /(?:^|\/)pages\/(api\/.*)\.[cm]?[jt]s$/.exec(rel);
  if (m) return normPath(m[1].replace(/\/index$/, ""));
  m = /(?:^|\/)src\/routes\/(.*?)\/?\+server\.[jt]s$/.exec(rel);
  if (m) return normPath(m[1].split("/").filter((s) => !/^\(.*\)$/.test(s)).join("/"));
  m = /(?:^|\/)src\/pages\/(.*)\.[jt]s$/.exec(rel);
  if (m) return normPath(m[1].replace(/\/index$/, ""));
  return null;
}

// Lines of a block that starts at line i (0-based): braces for C-like code, indentation for Python.
// first: the text to read on line i instead of the whole line.
export function blockEnd(lines, i, py = false, first = lines[i]) {
  if (py) {
    const ind = lines[i].match(/^\s*/)[0].length;
    let j = i + 1;
    while (j < lines.length && (!lines[j].trim() || lines[j].match(/^\s*/)[0].length > ind || /^\s*[)\]]/.test(lines[j]))) j++;
    return j - 1;
  }
  let depth = 0, seen = false;
  for (let j = i; j < lines.length && j < i + 2000; j++) {
    const s = (j === i ? first : lines[j]).replace(/\/\/.*$/, "").replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, "\"\"");
    for (const ch of s) { if (ch === "{") { depth++; seen = true; } else if (ch === "}") depth--; }
    if (seen && depth <= 0) return j;
  }
  return Math.min(lines.length - 1, i + 60);
}

const ROUTER = /\b([A-Za-z_$][\w$]*)\.(get|post|put|patch|delete|all|head|options|use)\s*\(\s*(['"`])(\/[^'"`]*)\3/;
const GOROUTE = /\b(?:HandleFunc|Handle)\(\s*"(?:(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+)?(\/[^"]*)"|\b\w+\.(GET|POST|PUT|PATCH|DELETE|Get|Post|Put|Patch|Delete)\(\s*"(\/[^"]*)"/;
const PYDECO = /^\s*@\w+\.(get|post|put|patch|delete|route|api_route)\(\s*['"]([^'"]+)['"](.*)$/;
const STARLETTE = /\bRoute\(\s*['"]([^'"]+)['"]\s*,\s*(?:endpoint\s*=\s*)?([\w.]+)(.*)$/;
const NEST_CTRL = /@Controller\(\s*(?:['"`]([^'"`]*)['"`])?/;
const NEST_METHOD = /^\s*@(Get|Post|Put|Patch|Delete|All|Head|Options)\(\s*(?:['"`]([^'"`]*)['"`])?\s*\)/;
const EXPORT_METHOD = /^\s*export\s+(?:async\s+)?(?:function\s+|const\s+|let\s+)(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|ALL)\b/;
const WORKER_PATH = /(?:pathname\s*===?\s*|case\s+|pathname\.startsWith\(\s*)(['"`])(\/[^'"`]*)\1/;

function defOf(repo, name, prefer) {
  const short = name.split(".").pop();
  const re = new RegExp(`(?:function\\s+${short}\\b|\\b(?:const|let|var)\\s+${short}\\s*=|^\\s*(?:async\\s+)?def\\s+${short}\\b|^func\\s+(?:\\([^)]*\\)\\s*)?${short}\\b|^\\s*(?:public\\s+|private\\s+)?(?:async\\s+)?${short}\\s*\\([^)]*\\)\\s*[:{])`);
  for (const f of [prefer, ...repo.files.filter((x) => x !== prefer && repo.server(x))]) {
    const ls = repo.lines(f);
    for (let i = 0; i < ls.length; i++) if (re.test(ls[i])) return { file: f, line: i + 1, end: blockEnd(ls, i, f.endsWith(".py")) + 1 };
  }
  return null;
}

export function findEntries(repo) {
  const entries = [];
  const add = (e) => entries.push(e);
  for (const f of repo.files) {
    if (!repo.server(f)) continue;
    const ls = repo.lines(f), py = f.endsWith(".py"), text = repo.text(f);
    const fr = fileRoute(f);
    // File routes: Next.js app router, pages/api, SvelteKit +server, Astro endpoints.
    if (fr !== null) {
      const hits = [];
      ls.forEach((l, i) => { const m = EXPORT_METHOD.exec(l); if (m) hits.push([m[1] === "ALL" ? "ANY" : m[1], i]); });
      const exp = /export\s*\{([^{}]*)\}/.exec(text);
      if (exp) for (const part of exp[1].split(",")) { const m = /(?:\w+\s+as\s+)?(GET|POST|PUT|PATCH|DELETE)\b\s*$/.exec(part.trim()); if (m) hits.push([m[1], ls.findIndex((l) => l.includes(part.trim()))]); }
      if (!hits.length && /pages\/api\//.test(f)) { const i = ls.findIndex((l) => /export\s+default/.test(l)); if (i >= 0) hits.push(["ANY", i]); }
      hits.sort((a, b) => a[1] - b[1]).forEach(([method, i], k) => add({ kind: "route", method, path: fr, file: f, line: i + 1, end: k + 1 < hits.length ? hits[k + 1][1] : blockEnd(ls, i) + 1, style: "file" }));
      if (hits.length) continue;
    }
    // Server actions.
    if (/^\s*["']use server["']/.test(text)) ls.forEach((l, i) => { const m = /^\s*export\s+async\s+function\s+(\w+)/.exec(l); if (m) add({ kind: "action", method: "POST", path: `action:${m[1]}`, file: f, line: i + 1, end: blockEnd(ls, i) + 1, style: "action" }); });
    let ctrl = null;
    for (let i = 0; i < ls.length; i++) {
      const l = ls[i];
      if (/^\s*(\/\/|#|\*)/.test(l)) continue;
      let m;
      // A registration is a statement; `await api.get("/x")` or `const r = client.get("/x")` is a call.
      if ((m = ROUTER.exec(l)) && m[2] !== "use" && !/\b(test|it|describe)\(/.test(l) && !/(=|\bawait|\breturn|\(|,)\s*$/.test(l.slice(0, m.index))) {
        const method = m[2] === "all" ? "ANY" : m[2].toUpperCase();
        // A named handler as the last argument: its body is elsewhere.
        const args = l.slice(m.index + m[0].length);
        const last = /,\s*([A-Za-z_$][\w$.]*)\s*\)\s*;?\s*$/.exec(args)?.[1];
        const inline = /=>|function\s*\(/.test(args) || !last;
        add({ kind: "route", method, path: normPath(m[4]), file: f, line: i + 1, end: inline ? blockEnd(ls, i) + 1 : i + 1, style: "router", receiver: m[1], handler: !inline && last ? last : null });
        continue;
      }
      if ((m = GOROUTE.exec(l))) {
        const method = (m[1] || m[3] || "ANY").toUpperCase(), path = m[2] || m[4];
        const h = /,\s*([\w.]+)\s*\)\s*$/.exec(l)?.[1];
        add({ kind: "route", method, path: normPath(path), file: f, line: i + 1, end: /func\s*\(/.test(l) ? blockEnd(ls, i) + 1 : i + 1, style: "go", handler: /func\s*\(/.test(l) ? null : h });
        continue;
      }
      if (py && (m = PYDECO.exec(l))) {
        const ms = /methods\s*=\s*\[([^\]]*)\]/.exec(m[3])?.[1];
        const methods = m[1] === "route" || m[1] === "api_route" ? (ms ? ms.match(/[A-Z]+/g) : ["GET"]) : [m[1].toUpperCase()];
        let j = i + 1; while (j < ls.length && !/^\s*(async\s+)?def\s/.test(ls[j])) j++;
        for (const method of methods) add({ kind: "route", method, path: normPath(m[2]), file: f, line: i + 1, end: j < ls.length ? blockEnd(ls, j, true) + 1 : i + 1, style: "python" });
        continue;
      }
      if (py && (m = STARLETTE.exec(l))) {
        const ms = /methods\s*=\s*\[([^\]]*)\]/.exec(m[3])?.[1];
        for (const method of ms ? ms.match(/[A-Z]+/g) : ["GET"]) add({ kind: "route", method, path: normPath(m[1]), file: f, line: i + 1, end: i + 1, style: "python", handler: m[2] });
        continue;
      }
      if ((m = NEST_CTRL.exec(l))) { ctrl = m[1] || ""; continue; }
      if (ctrl !== null && (m = NEST_METHOD.exec(l))) {
        let j = i + 1; while (j < ls.length && (/^\s*@/.test(ls[j]) || !ls[j].trim())) j++;
        add({ kind: "route", method: m[1] === "All" ? "ANY" : m[1].toUpperCase(), path: normPath(`${ctrl}/${m[2] || ""}`), file: f, line: i + 1, end: blockEnd(ls, j) + 1, style: "nest" });
        continue;
      }
      if (/^\s*(?:async\s+)?(?:fetch)\s*\(\s*(?:req|request)/.test(l) && /export\s+default|fetch\s*\(/.test(text) && /export\s+default\s*\{/.test(text)) {
        add({ kind: "route", method: "ANY", path: "/*", file: f, line: i + 1, end: blockEnd(ls, i) + 1, style: "worker" });
        continue;
      }
      if ((m = WORKER_PATH.exec(l)) && /export\s+default\s*\{|extends DurableObject/.test(text)) {
        const meth = /method\s*===?\s*['"](\w+)['"]/.exec(l)?.[1];
        const h = /return\s+(?:await\s+)?(\w+)\(/.exec(l)?.[1];
        add({ kind: "route", method: meth ? meth.toUpperCase() : "ANY", path: normPath(m[2]), file: f, line: i + 1, end: i + 1, style: "dispatch", handler: h && !/^(Response|json|new)$/.test(h) ? h : null });
        continue;
      }
      if (/^\s*(?:async\s+)?scheduled\s*\(/.test(l) || /@Cron\(|cron\.schedule\(|scheduleJob\(/.test(l)) { add({ kind: "cron", method: "-", path: "cron", file: f, line: i + 1, end: blockEnd(ls, i) + 1, style: "cron" }); continue; }
      if (/^\s*(?:async\s+)?queue\s*\(\s*\w+/.test(l) || (m = /new\s+Worker\(\s*['"`]([^'"`]+)['"`]/.exec(l)) || /@Processor\(/.test(l)) { add({ kind: "consumer", method: "-", path: `queue:${m?.[1] || "batch"}`, file: f, line: i + 1, end: blockEnd(ls, i) + 1, style: "queue" }); continue; }
      if ((m = /^\s*export\s+class\s+(\w+)\s+(?:extends|implements)\s+DurableObject\b/.exec(l))) { add({ kind: "durable-object", method: "-", path: `do:${m[1]}`, file: f, line: i + 1, end: blockEnd(ls, i) + 1, style: "do" }); continue; }
      if (/^\s*(?:async\s+)?alarm\s*\(\s*\)/.test(l)) { add({ kind: "alarm", method: "-", path: "alarm", file: f, line: i + 1, end: blockEnd(ls, i) + 1, style: "do" }); continue; }
    }
  }
  // Named handlers: the body they point at.
  for (const e of entries) if (e.handler) { const d = defOf(repo, e.handler, e.file); if (d) e.body = d; }
  // A route block that spans later routes in the same file ends where the next one starts.
  const byFile = new Map();
  for (const e of entries) (byFile.get(e.file) || byFile.set(e.file, []).get(e.file)).push(e);
  for (const list of byFile.values()) {
    list.sort((a, b) => a.line - b.line);
    list.forEach((e, k) => { if (k + 1 < list.length && e.end >= list[k + 1].line && e.style !== "do") e.end = Math.max(e.line, list[k + 1].line - 1); });
  }
  // A Worker's fetch() that dispatches by path is covered by its dispatch entries.
  for (let i = entries.length - 1; i >= 0; i--) if (entries[i].style === "worker" && entries.some((x) => x.style === "dispatch" && x.file === entries[i].file)) entries.splice(i, 1);
  for (const e of entries) if (e.kind === "route" && /webhook|callback|\/hooks?\//i.test(e.path)) e.kind = "webhook";
  entries.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  entries.forEach((e, i) => { e.id = `R${i + 1}`; e.group = groupOf(e.path); });
  return entries;
}

// Route group: the path up to its last fixed segment's parent; "family": the first segment after /api.
export function groupOf(path) {
  if (!path.startsWith("/")) return path.split(":")[0];
  const segs = path.split("/").filter(Boolean).filter((s) => !/^\{/.test(s));
  const start = segs[0] === "api" ? (/^v\d+$/.test(segs[1] || "") ? 2 : 1) : /^v\d+$/.test(segs[0] || "") ? 1 : 0;
  return "/" + segs.slice(0, start + 1).join("/");
}

// The lines an entry covers: its own block, plus the body of a named handler.
// Also one hop into functions the handler calls that are defined in its own file (a helper such as
// moveFunds next to the route), so effects and guards in them count for the entry.
// ponytail: one hop, same file only; follow imports when a fixture shows the miss.
const regionCache = new WeakMap();
export function regionLines(repo, e) {
  if (!regionCache.has(repo)) regionCache.set(repo, new Map());
  const cache = regionCache.get(repo), key = `${e.file}:${e.line}:${e.end}:${e.body?.file}:${e.body?.line}`;
  if (cache.has(key)) return cache.get(key);
  const out = [], seen = new Set();
  const take = (file, a, b) => { const k = `${file}:${a}`; if (seen.has(k)) return; seen.add(k); const ls = repo.lines(file); for (let i = a; i <= Math.min(b, ls.length); i++) out.push({ file, line: i, text: ls[i - 1] }); };
  take(e.file, e.line, e.end);
  if (e.body) take(e.body.file, e.body.line, e.body.end);
  for (const f of new Set(out.map((l) => l.file))) {
    const ls = repo.lines(f), defs = localDefs(repo, f);
    const called = new Set(out.filter((l) => l.file === f).flatMap((l) => [...(l.text || "").matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)].map((m) => m[1])));
    for (const [name, d] of defs) if (called.has(name) && !(d.line >= e.line && d.line <= e.end)) take(f, d.line, Math.min(d.end, d.line + 80));
    void ls;
  }
  cache.set(key, out);
  return out;
}
const defsCache = new WeakMap();
function localDefs(repo, f) {
  if (!defsCache.has(repo)) defsCache.set(repo, new Map());
  const c = defsCache.get(repo);
  if (!c.has(f)) {
    const ls = repo.lines(f), py = f.endsWith(".py"), m = new Map();
    ls.forEach((l, i) => {
      const d = /^\s*(?:export\s+)?(?:async\s+)?function\s+(\w+)|^\s*(?:export\s+)?const\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>|^\s*(?:async\s+)?def\s+(\w+)|^func\s+(?:\([^)]*\)\s*)?(\w+)/.exec(l);
      const n = d && (d[1] || d[2] || d[3] || d[4]);
      if (n && !m.has(n)) m.set(n, { line: i + 1, end: blockEnd(ls, i, py) + 1 });
    });
    c.set(f, m);
  }
  return c.get(f);
}

// ---------- effects ----------
export const EFFECT = {
  write: /\.(insert|insertOne|insertMany|update|updateOne|updateMany|upsert|create|createMany|save|destroy|remove|deleteOne|deleteMany|findOneAndUpdate|findByIdAndUpdate|findOneAndDelete|replaceOne|bulkWrite)\s*\(|\b(INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b|\.(put|delete)\s*\(\s*(?![`'"]\/)[`'"\w]/i,
  outbound: /(?<![.\w])(?<!\b(?:async|function)\s+)fetch\s*\((?!\s*\)\s*(?::[^{]*)?\{)|\baxios(?:\.(?:get|post|put|patch|delete|request))?\s*\(|\bgot(?:\.\w+)?\s*\(|\bhttps?\.(?:get|request)\s*\(|\brequests\.(?:get|post|put|patch|delete)\s*\(|\bhttpx\.\w+\(|\bhttp\.(?:Get|Post|NewRequest)\(/,
  send: /\bsend(?:Email|Mail|Message|Notification|Sms|Push)\s*\(|\.sendMail\s*\(|\bemails\.send\s*\(|\b\w*(?:queue|Queue|QUEUE)\w*\.(?:add|send|sendBatch|enqueue)\s*\(|\bpublish\s*\(|\benqueue\s*\(/,
  tx: /\b(?:transaction|\$transaction|withTransaction|startSession|BEGIN|db\.tx|sql\.begin|\.batch)\b/,
  // SDK calls to a model or payment provider: outbound calls whose method happens to be named create.
  sdk: /\.(?:messages|chat\.completions|completions|responses|embeddings|images)\.(?:create|stream|parse)\s*\(|\b(?:generateText|streamText|generateObject|streamObject)\s*\(|\.generateContent\s*\(|\bstripe\.(?:\w+\.)?\w+\.(?:create|update|confirm|capture)\s*\(/,
};
export function effectsOf(lines) {
  const fx = { write: [], outbound: [], send: [], tx: false };
  for (const l of lines) {
    if (/^\s*(\/\/|#|\*)/.test(l.text || "")) continue;
    const sdk = EFFECT.sdk.test(l.text || "");
    if (sdk) fx.outbound.push(`${l.file}:${l.line}`);
    for (const k of ["write", "outbound", "send"]) if (!(sdk && k !== "send") && EFFECT[k].test(l.text)) fx[k].push(`${l.file}:${l.line}`);
    if (EFFECT.tx.test(l.text)) fx.tx = true;
  }
  return fx;
}

// ---------- guards ----------
// Candidate guard identifiers: names that look like checks and appear in at least two entries.
const GUARD_NAME = /\b((?:require|ensure|assert|check|verify|with|is|has|must|guard|protect|authenticate|authorize|authorise)[A-Z]\w*|auth\w*|\w*(?:Auth|Guard|Admin|Session|RateLimit|Limiter|Limit)\b|limiter|rateLimit\w*|@UseGuards\(\s*\w+)/g;
export function guardCandidates(repo, entries) {
  const seen = new Map();
  for (const e of entries) {
    const names = new Set();
    for (const l of regionLines(repo, e)) for (const m of (l.text || "").matchAll(GUARD_NAME)) names.add(m[1].replace(/^@UseGuards\(\s*/, ""));
    for (const n of names) seen.set(n, (seen.get(n) || 0) + 1);
  }
  return [...seen].filter(([n, c]) => c >= 2 && n.length > 3 && !/^(authorization|authors?|author|isArray|isNaN|isFinite|isInteger|isSafeInteger|isBuffer|isIP|isDate|isEmpty|isString|isNumber|hasOwnProperty|hasOwn|withCredentials|withTimeout|checked|checkbox)$/i.test(n)).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([n, c]) => ({ name: n, entries: c }));
}

// Next.js middleware: the path prefixes it runs on, so a guard there covers those routes.
function middlewareScope(repo) {
  const f = repo.files.find((x) => /(^|\/)(src\/)?middleware\.[jt]s$/.test(x));
  if (!f) return null;
  const t = repo.text(f);
  const m = /matcher\s*:\s*(\[[^\]]*\]|['"`][^'"`]+['"`])/.exec(t);
  const prefixes = m ? [...m[1].matchAll(/['"`](\/[^'"`]*)['"`]/g)].map((x) => x[1].replace(/\/?(:\w+\*?|\(.*\)|\*).*$/, "")) : ["/"];
  return { file: f, text: t, prefixes };
}

// Guards written inline rather than named: an environment gate counts as a guard for the matrix.
export const BUILTIN_GUARDS = { "env-gate": /process\.env\.NODE_ENV\s*[!=]==?|import\.meta\.env\.(DEV|PROD)\b/ };
export function guardMatrix(repo, entries, named) {
  const mw = middlewareScope(repo);
  const guards = [...named, ...Object.keys(BUILTIN_GUARDS).filter((g) => entries.some((e) => regionLines(repo, e).some((l) => BUILTIN_GUARDS[g].test(l.text || ""))))];
  const fileLevel = new Map();
  const has = (e, g) => {
    if (BUILTIN_GUARDS[g]) return regionLines(repo, e).some((l) => BUILTIN_GUARDS[g].test(l.text || ""));
    const re = new RegExp(`\\b${g.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
    if (regionLines(repo, e).some((l) => re.test(l.text || ""))) return true;
    // File-level application: .use(guard), @UseGuards(guard) on the class, or a wrapper around every export.
    const key = `${e.file}|${g}`;
    if (!fileLevel.has(key)) fileLevel.set(key, repo.lines(e.file).some((l) => re.test(l) && /\.use\(|@UseGuards|router\s*=|app\s*=|export\s+default\s+\w+\(/.test(l)));
    if (fileLevel.get(key)) return true;
    return !!(mw && re.test(mw.text) && mw.prefixes.some((p) => e.path.startsWith(p || "/")));
  };
  const rows = entries.filter((e) => e.kind === "route" || e.kind === "webhook" || e.kind === "action").map((e) => ({ id: e.id, kind: e.kind, method: e.method, path: e.path, group: e.group, guards: guards.filter((g) => has(e, g)) }));
  // Outliers: within a group, a guard carried by at least 60% (across the whole API, 80%) and 2 or more
  // entries of the same method class (mutating or safe) that one entry lacks. Webhooks and paths that are
  // public by nature (sign-in, reset, health) are never outliers: their own checks cover them.
  // ponytail: path-name heuristic for "public by nature"; read the profile's public list if it misfires.
  const outliers = [];
  const cls = (r) => (MUTATING.has(r.method) ? "mutating" : "safe");
  const publicByNature = (r) => r.kind === "webhook" || /(^|\/)(login|logout|signin|sign-in|signup|sign-up|register|password|reset|forgot|otp|magic|oauth|callback|health|healthz|ready|readyz|live|livez|status|ping|\.well-known)(\/|$)/i.test(r.path);
  for (const g of guards) for (const scope of ["group", "api"]) {
    const buckets = new Map();
    for (const r of rows) { const k = `${scope === "group" ? r.group : "*"}|${cls(r)}`; (buckets.get(k) || buckets.set(k, []).get(k)).push(r); }
    for (const [k, rs] of buckets) {
      const withG = rs.filter((r) => r.guards.includes(g));
      if (rs.length < 3 || withG.length < 2 || withG.length / rs.length < (scope === "group" ? 0.6 : 0.8) || withG.length === rs.length) continue;
      for (const r of rs) if (!r.guards.includes(g) && !publicByNature(r) && !outliers.some((o) => o.id === r.id && o.guard === g))
        outliers.push({ id: r.id, guard: g, scope: scope === "group" ? r.group : "the whole API", carried: withG.length, of: rs.length, cls: k.split("|")[1], siblings: withG.slice(0, 4).map((x) => x.id) });
    }
  }
  return { rows, outliers, middleware: mw ? { file: mw.file, prefixes: mw.prefixes } : null };
}

// ---------- documents, specs, migrations, kept candidates ----------
export function documents(repo) {
  const specs = repo.files.filter((f) => /(^|\/)(openapi|swagger|api)[\w.-]*\.(ya?ml|json)$/i.test(f) && /openapi|swagger/i.test(repo.text(f).slice(0, 400)));
  const migrations = repo.files.filter((f) => f.endsWith(".sql") && /(migrat|drizzle|schema|db\/)/i.test(f) && !isTest(f));
  const docs = repo.files.filter((f) => /(^|\/)(known[-_]?issues|KNOWN_ISSUES|ARCHITECTURE|DECISIONS|SECURITY|THREAT[-_]?MODEL)[^/]*\.md$/i.test(f) || /(^|\/)(adr|adrs|decisions|docs\/decisions)\/[^/]+\.md$/i.test(f) || /(^|\/)ADR[-_]?\d+[^/]*\.md$/i.test(f));
  const agentFiles = repo.files.filter((f) => /(^|\/)(CLAUDE|AGENTS|GEMINI)\.md$|\.cursorrules$|copilot-instructions\.md$/.test(f));
  return { specs, migrations, docs, agentFiles, profile: repo.has(".plumb.md") ? ".plumb.md" : null };
}

// Spec paths and methods: JSON parsed; YAML read by indentation under `paths:` (no YAML dependency).
export function specOperations(repo, file) {
  const ops = [];
  const t = repo.text(file);
  if (file.endsWith(".json")) {
    try { const j = JSON.parse(t); for (const [p, v] of Object.entries(j.paths || {})) for (const m of Object.keys(v)) if (METHODS.includes(m.toUpperCase())) ops.push({ method: m.toUpperCase(), path: normPath(p) }); } catch {}
    return ops;
  }
  let inPaths = false, cur = null, pathIndent = -1;
  for (const l of t.split("\n")) {
    if (/^paths:\s*$/.test(l)) { inPaths = true; continue; }
    if (inPaths && /^\S/.test(l)) inPaths = false;
    if (!inPaths) continue;
    const m = /^(\s+)(['"]?)(\/[^'":]*)\2:\s*$/.exec(l);
    if (m && (pathIndent < 0 || m[1].length === pathIndent)) { pathIndent = m[1].length; cur = normPath(m[3]); continue; }
    const mm = /^(\s+)(get|post|put|patch|delete|head|options):\s*$/.exec(l);
    if (mm && cur && mm[1].length > pathIndent) ops.push({ method: mm[2].toUpperCase(), path: cur });
  }
  return ops;
}

const KEPT_DOC = /^\s*(?:[-*]|\d+\.)\s+(.{12,})$/;
const KEPT_CODE = /\b(?:deliberate(?:ly)?|intentional(?:ly)?|by design|trade-?off|known issue|accepted risk|fail[- ]open|best[- ]effort|on purpose|ponytail:|plumb:\s*kept)\b/i;
export function keptCandidates(repo, docs) {
  const out = [];
  for (const f of docs.docs) repo.lines(f).forEach((l, i) => { const m = KEPT_DOC.exec(l); if (m && out.length < 80) out.push({ file: f, line: i + 1, text: m[1].trim().slice(0, 200), from: "doc" }); });
  for (const f of repo.files) {
    if (!repo.server(f) && !(f.endsWith(".sql") && !isTest(f))) continue;
    repo.lines(f).forEach((l, i) => { const m = /\/\/|#|\*|--/.exec(l), note = m && l.slice(m.index + m[0].length); if (note && KEPT_CODE.test(note) && out.length < 160) out.push({ file: f, line: i + 1, text: note.trim().slice(0, 200), from: "code" }); });
  }
  return out.map((k, i) => ({ id: `K${i + 1}`, ...k }));
}

// Paths a kept entry covers: a code comment covers its file within 25 lines; a document line covers
// every file path it names.
export function keptCovers(k, file, line) {
  if (k.from === "code") return k.file === file && Math.abs(k.line - line) <= 25;
  const named = [...k.text.matchAll(/`?([\w./[\]-]+\.\w{1,5})(?::\d+)?`?/g)].map((m) => m[1].replace(/^\.\//, ""));
  return named.some((n) => file === n || file.endsWith("/" + n));
}

export function profileOf(repo) {
  const out = { scale: false, tenancy: null, gateway: "", guide: "", consumers: "", notes: [] };
  if (!repo.has(".plumb.md")) return out;
  for (const l of repo.lines(".plumb.md")) {
    const m = /^\s*[-*]?\s*(\w[\w-]*)\s*:\s*(.+)$/.exec(l);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === "scale") out.scale = /\b(multi|several|many|services|high|large|millions|thousands|cluster)\b/i.test(v);
    else if (k === "tenancy") out.tenancy = /single|none|no\b/i.test(v) ? "single" : "multi";
    else if (k in out && typeof out[k] === "string") out[k] = v;
    else out.notes.push(`${m[1]}: ${v}`);
  }
  return out;
}

export function buildInventory(repo) {
  const { targets, stack, platforms } = detectTargets(repo);
  const entries = findEntries(repo);
  if (entries.some((e) => e.kind === "route" || e.kind === "webhook")) targets.push("http");
  const docs = documents(repo);
  if (docs.specs.length) targets.push("openapi");
  for (const e of entries) e.effects = effectsOf(regionLines(repo, e));
  const spec = docs.specs.flatMap((f) => specOperations(repo, f).map((o) => ({ ...o, file: f })));
  return { targets: [...new Set(targets)], stack, platforms, entries, docs, spec, kept: keptCandidates(repo, docs), profile: profileOf(repo), guards: guardCandidates(repo, entries), files: repo.files.length, languages: [...new Set(repo.files.filter(isCode).map(lang))] };
}
