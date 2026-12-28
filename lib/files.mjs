// Lists and reads the audited repo, and holds the only functions that touch <repo>/.plumb/. Nothing here
// executes repo content or follows a link out of the repo.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, renameSync, statSync, lstatSync, realpathSync, existsSync } from "node:fs";
import { join, relative, resolve, sep, extname, basename } from "node:path";

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "out", ".next", ".nuxt", ".svelte-kit", ".output", ".wrangler", ".vercel",
  ".turbo", ".cache", "coverage", "vendor", ".plumb", "__pycache__", ".venv", "venv", "env", "target", ".idea", ".vscode", ".open-next", "bower_components", ".terraform"]);
export const CODE_EXT = new Set([".js", ".mjs", ".cjs", ".ts", ".mts", ".cts", ".jsx", ".tsx", ".py", ".go", ".rb", ".java", ".kt", ".php", ".rs", ".cs", ".astro", ".svelte", ".vue"]);
const TEXT_EXT = new Set([...CODE_EXT, ".sql", ".json", ".jsonc", ".toml", ".yaml", ".yml", ".md", ".prisma", ".graphql", ".gql", ".proto", ".env", ".ini", ".cfg", ".txt", ".http", ".hurl", ".tf", ".conf"]);
const MAX_BYTES = 512 * 1024, MAX_FILES = 20000, MAX_LINE = 1000;

export const isTest = (rel) => /(^|\/)(test|tests|__tests__|spec|specs|e2e[\w-]*|fixtures?|__mocks__|mocks?|testdata|playwright|benchmarks?|evals?)\//i.test(rel) || /\.(test|spec|e2e)\.[a-z]+$/i.test(rel) || /(^|\/)(test_[^/]+|[^/]+_test)\.(py|go)$/.test(rel);
export const isCode = (rel) => CODE_EXT.has(extname(rel).toLowerCase());
export const lang = (rel) => { const e = extname(rel).toLowerCase(); return e === ".py" ? "python" : e === ".go" ? "go" : e === ".sql" ? "sql" : CODE_EXT.has(e) ? "js" : "text"; };

// ---- .plumb/ ----
// The repo under review can ship its own .plumb as a link to somewhere else, or a link inside it. Every
// read and write refuses links, so a review never leaves <repo>/.plumb/.
function plumbPath(root, name) {
  let p = root;
  for (const part of [".plumb", ...name.split("/")]) {
    p = join(p, part);
    let st = null;
    try { st = lstatSync(p); } catch {}
    if (st?.isSymbolicLink()) throw new Error(`${relative(root, p)} is a symbolic link; plumb reads and writes only inside <repo>/.plumb. Remove the link and run again.`);
  }
  return p;
}
export function writePlumb(root, name, text) {
  const p = plumbPath(root, name);
  mkdirSync(join(p, ".."), { recursive: true });
  // A new file renamed into place: if p is a hard link to a file elsewhere, that file is left alone.
  const tmp = `${p}.${process.pid}-${Date.now()}.tmp`;
  writeFileSync(tmp, text, { flag: "wx" });
  renameSync(tmp, p);
}
export const readPlumb = (root, name) => readFileSync(plumbPath(root, name), "utf8");

// Infrastructure and deploy files whose names have no telling extension.
const NAMED = /^((.+\.)?Dockerfile(\..+)?|Containerfile|Procfile|Caddyfile|sshd_config|\.env(\..+)?|go\.mod|requirements.*\.txt|Gemfile)$/;

// Every text file under root, as paths relative to it (with "/" separators), sorted. skipped, when given,
// collects the source files left out because of a limit, so the report can say so.
export function listFiles(root, skipped = { large: [], capped: false, long: [] }) {
  const out = [];
  const walk = (dir) => {
    if (out.length >= MAX_FILES) { skipped.capped = true; return; }
    let names;
    try { names = readdirSync(dir).sort(); } catch { return; }
    for (const n of names) {
      const p = join(dir, n);
      let st;
      try { st = lstatSync(p); } catch { continue; }
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) { if (!SKIP_DIRS.has(n) && !(n.startsWith(".") && n !== ".github" && n !== ".claude-plugin")) walk(p); continue; }
      const ext = extname(n).toLowerCase();
      if (!(TEXT_EXT.has(ext) || NAMED.test(n)) || /\.min\.js$/.test(n) || /(^|\.)lock(\.json)?$|lock\.yaml$/.test(n)) continue;
      const rel = relative(root, p).split(sep).join("/");
      if (out.length >= MAX_FILES) { skipped.capped = true; return; }
      if (st.size <= MAX_BYTES) out.push(rel);
      else if (CODE_EXT.has(ext) || ext === ".sql") skipped.large.push(rel);
    }
  };
  walk(root);
  return out;
}

const UI_DEPS = /^(react|react-dom|vue|svelte|solid-js|preact|@angular\/core|lit)$/;
const SERVER_DEPS = /^(next|express|hono|fastify|@nestjs\/core|astro|wrangler|@sveltejs\/kit|koa|@cloudflare\/workers-types|itty-router|elysia|@hapi\/hapi|restify|polka)$/;
const UI_PATH = /(^|\/)(components|islands|hooks|public|static|assets|styles|frontend|client|ui|views|widgets|releases)\/|\.(tsx|jsx|vue|svelte)$/;
const SCRIPT_PATH = /(^|\/)(scripts|bin|tools|migrations\/seed|seeds?|docs|examples?)\//;

export class Repo {
  constructor(root) {
    this.root = realpathSync(resolve(root));
    this.skipped = { large: [], capped: false, long: [] };
    this.files = listFiles(this.root, this.skipped);
    this.set = new Set(this.files);
    this.cache = new Map();
    this.split = new Map();
  }
  has(rel) { return this.set.has(rel); }
  text(rel) {
    if (!this.cache.has(rel)) { let t = ""; try { t = readFileSync(join(this.root, rel), "utf8"); } catch {} this.cache.set(rel, t); }
    return this.cache.get(rel);
  }
  // Lines as patterns see them: the first 1,000 characters of each. Patterns such as "x[^;]*y" take
  // quadratic time on a long line, so without the cap one crafted or generated file could stall a review.
  lines(rel) {
    if (!this.split.has(rel)) {
      let cut = false;
      this.split.set(rel, this.rawLines(rel).map((l) => (l.length > MAX_LINE ? ((cut = true), l.slice(0, MAX_LINE)) : l)));
      if (cut && (isCode(rel) || rel.endsWith(".sql")) && !isTest(rel)) this.skipped.long.push(rel); // for the report
    }
    return this.split.get(rel);
  }
  // Whole lines: for quoting code and for searching for a term.
  rawLines(rel) { return this.text(rel).split("\n"); }
  // A path the caller gave, as a repo-relative path, or null if it is outside the repo or not a listed file.
  rel(p) {
    const s = String(p).trim().replace(/^\.\//, "");
    const abs = resolve(this.root, s);
    if (abs !== this.root && !abs.startsWith(this.root + sep)) return null;
    const r = relative(this.root, abs).split(sep).join("/");
    return this.set.has(r) ? r : null;
  }
  // Package a file belongs to: a front-end-only package (UI dependencies, no server framework) is not
  // audited as a backend.
  uiPackage(rel) {
    this.pkgs ||= new Map();
    const parts = rel.split("/");
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = [...parts.slice(0, i), "package.json"].join("/");
      if (!this.set.has(p)) continue;
      if (!this.pkgs.has(p)) {
        let deps = [];
        try { const j = JSON.parse(this.text(p)); deps = Object.keys({ ...j.dependencies, ...j.devDependencies }); } catch {}
        this.pkgs.set(p, deps.some((d) => UI_DEPS.test(d)) && !deps.some((d) => SERVER_DEPS.test(d)));
      }
      return this.pkgs.get(p);
    }
    return false;
  }
  // Code that runs on a server: not a test, not a build or ops script, not browser code.
  server(rel) {
    if (!isCode(rel) || isTest(rel) || SCRIPT_PATH.test(rel)) return false;
    if (/(^|\/)(app|pages)\/api\/|(^|\/)route\.[cm]?[jt]sx?$|\+server\.[jt]s$|(^|\/)(server|api|worker|workers|functions|backend|lib\/server)\//.test(rel)) return !this.uiPackage(rel);
    if (UI_PATH.test(rel) || this.uiPackage(rel)) return false;
    return !/^\s*["']use client["']/.test(this.text(rel).slice(0, 200));
  }
  // Every line in the repo's code that matches re, as { file, line, text }. For "absent" claims.
  grep(re, { code = true, tests = true, max = 20 } = {}) {
    const out = [];
    for (const f of this.files) {
      if (!tests && isTest(f)) continue;
      if (code && !isCode(f) && !/\.(sql|toml|jsonc?|ya?ml)$/.test(f)) continue;
      const ls = this.rawLines(f);
      for (let i = 0; i < ls.length && out.length < max; i++) if (re.test(ls[i])) out.push({ file: f, line: i + 1, text: ls[i].trim().slice(0, 160) });
      if (out.length >= max) break;
    }
    return out;
  }
}

export const exists = existsSync;
export const statFile = statSync;
export const base = basename;
