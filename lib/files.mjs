// Lists and reads the audited repo. Read-only: nothing here writes, executes or follows a link out of the repo.
import { readdirSync, readFileSync, statSync, lstatSync, realpathSync, existsSync } from "node:fs";
import { join, relative, resolve, sep, extname, basename } from "node:path";

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "out", ".next", ".nuxt", ".svelte-kit", ".output", ".wrangler", ".vercel",
  ".turbo", ".cache", "coverage", "vendor", ".plumb", "__pycache__", ".venv", "venv", "env", "target", ".idea", ".vscode", ".open-next", "bower_components", ".terraform"]);
export const CODE_EXT = new Set([".js", ".mjs", ".cjs", ".ts", ".mts", ".cts", ".jsx", ".tsx", ".py", ".go", ".rb", ".java", ".kt", ".php", ".rs", ".cs", ".astro", ".svelte", ".vue"]);
const TEXT_EXT = new Set([...CODE_EXT, ".sql", ".json", ".jsonc", ".toml", ".yaml", ".yml", ".md", ".prisma", ".graphql", ".gql", ".proto", ".env", ".ini", ".cfg", ".txt", ".http", ".hurl"]);
const MAX_BYTES = 512 * 1024, MAX_FILES = 20000;

export const isTest = (rel) => /(^|\/)(test|tests|__tests__|spec|specs|e2e[\w-]*|fixtures?|__mocks__|mocks?|testdata|playwright|benchmarks?|evals?)\//i.test(rel) || /\.(test|spec|e2e)\.[a-z]+$/i.test(rel) || /(^|\/)(test_[^/]+|[^/]+_test)\.(py|go)$/.test(rel);
export const isCode = (rel) => CODE_EXT.has(extname(rel).toLowerCase());
export const lang = (rel) => { const e = extname(rel).toLowerCase(); return e === ".py" ? "python" : e === ".go" ? "go" : e === ".sql" ? "sql" : CODE_EXT.has(e) ? "js" : "text"; };

// Every text file under root, as paths relative to it (with "/" separators), sorted.
export function listFiles(root) {
  const out = [];
  const walk = (dir) => {
    if (out.length >= MAX_FILES) return;
    let names;
    try { names = readdirSync(dir).sort(); } catch { return; }
    for (const n of names) {
      const p = join(dir, n);
      let st;
      try { st = lstatSync(p); } catch { continue; }
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) { if (!SKIP_DIRS.has(n) && !(n.startsWith(".") && n !== ".github" && n !== ".claude-plugin")) walk(p); continue; }
      const ext = extname(n).toLowerCase();
      if ((TEXT_EXT.has(ext) || /^(Dockerfile|Procfile|\.env(\..+)?|wrangler\.toml|go\.mod|requirements.*\.txt|Gemfile)$/.test(n)) && st.size <= MAX_BYTES && !/\.min\.js$/.test(n) && !/(^|\.)lock(\.json)?$|lock\.yaml$/.test(n))
        out.push(relative(root, p).split(sep).join("/"));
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
    this.files = listFiles(this.root);
    this.set = new Set(this.files);
    this.cache = new Map();
  }
  has(rel) { return this.set.has(rel); }
  text(rel) {
    if (!this.cache.has(rel)) { let t = ""; try { t = readFileSync(join(this.root, rel), "utf8"); } catch {} this.cache.set(rel, t); }
    return this.cache.get(rel);
  }
  lines(rel) { return this.text(rel).split("\n"); }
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
  grep(re, { code = true, max = 20 } = {}) {
    const out = [];
    for (const f of this.files) {
      if (code && !isCode(f) && !/\.(sql|toml|jsonc?|ya?ml)$/.test(f)) continue;
      const ls = this.lines(f);
      for (let i = 0; i < ls.length && out.length < max; i++) if (re.test(ls[i])) out.push({ file: f, line: i + 1, text: ls[i].trim().slice(0, 160) });
      if (out.length >= max) break;
    }
    return out;
  }
}

export const exists = existsSync;
export const statFile = statSync;
export const base = basename;
