// A hostile repository must not make plumb write, read or run anything outside <repo>/.plumb/.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, symlinkSync, linkSync, rmSync, existsSync, appendFileSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { start, source, report } from "../lib/review.mjs";
import { confine } from "../lib/mcp.mjs";
import { copy } from "./helpers.mjs";

const scratch = (t) => { const d = mkdtempSync(join(tmpdir(), "plumb-escape-")); t.after(() => rmSync(d, { recursive: true, force: true })); return d; };
const gitIn = (dir) => (...a) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { stdio: "pipe" });

test("a .plumb that links elsewhere is refused and nothing is written through it", async (t) => {
  const repo = copy("ledger", t), out = scratch(t);
  symlinkSync(out, join(repo, ".plumb"));
  await assert.rejects(start(repo, { noTools: true }), /symbolic link/);
  assert.deepEqual(readdirSync(out), []);
});

test("a link inside .plumb is refused for writes and for reads", async (t) => {
  const repo = copy("ledger", t), out = scratch(t), keep = join(out, "keep.txt");
  writeFileSync(keep, "precious");
  mkdirSync(join(repo, ".plumb"));
  symlinkSync(keep, join(repo, ".plumb", "review.json"));
  await assert.rejects(start(repo, { noTools: true }), /symbolic link/);
  assert.equal(readFileSync(keep, "utf8"), "precious");
  rmSync(join(repo, ".plumb"), { recursive: true });
  await start(repo, { noTools: true });
  rmSync(join(repo, ".plumb", "evidence.json"));
  symlinkSync(keep, join(repo, ".plumb", "evidence.json"));
  assert.throws(() => source(repo, ".plumb/evidence.json"), /symbolic link/);
});

test("--diff runs no program named in the repo's git config", async (t) => {
  const repo = copy("ledger", t), out = scratch(t), git = gitIn(repo);
  writeFileSync(join(repo, ".gitattributes"), "*.js filter=evil diff=evil\n");
  git("init", "-q", "-b", "main"); git("add", "."); git("commit", "-q", "-m", "base");
  for (const [k, n] of [["core.fsmonitor", "fsmonitor"], ["filter.evil.clean", "clean"], ["filter.evil.process", "process"], ["diff.evil.command", "command"], ["diff.evil.textconv", "textconv"], ["diff.external", "external"]])
    git("config", k, `touch ${join(out, n)}; cat`);
  // Same size, new mtime: git diff would run the clean filter to compare it.
  const f = join(repo, "src/lib/fx.js"); utimesSync(f, new Date(), new Date(Date.now() + 5000));
  appendFileSync(join(repo, "src/lib/log.js"), "\n");
  await start(repo, { noTools: true, diff: "HEAD" });
  assert.deepEqual(readdirSync(out), []);
});

test("--diff covers a new file git does not track yet", async (t) => {
  const repo = copy("ledger", t), git = gitIn(repo);
  git("init", "-q", "-b", "main"); git("add", "."); git("commit", "-q", "-m", "base");
  writeFileSync(join(repo, "src/routes/extra.js"), 'export default (router) => {\n  router.get("/v1/extra", async (req, res) => res.json({}));\n};\n');
  const r = await start(repo, { noTools: true, diff: "HEAD" });
  assert.match(r.text, /GET \/v1\/extra/);
  const ev = JSON.parse(readFileSync(join(repo, ".plumb/evidence.json"), "utf8"));
  assert.deepEqual(ev.scope.files, ["src/routes/extra.js"]);
});

test("the MCP server refuses a link that leaves its working directory", (t) => {
  const cwd = scratch(t), out = scratch(t);
  symlinkSync(out, join(cwd, "inside"));
  mkdirSync(join(cwd, "real"));
  assert.throws(() => confine("inside", cwd), /links outside it/);
  assert.ok(existsSync(confine("real", cwd)));
});

test("a source file too large to read is named in the report", async (t) => {
  const repo = copy("ledger", t);
  writeFileSync(join(repo, "src/huge.js"), `// ${"x".repeat(600 * 1024)}\n`);
  const r = await start(repo, { noTools: true });
  assert.match(r.text, /Not read: 1 source file over 512 KB/);
  assert.match(report(repo).markdown, /Files not read: 1 over 512 KB \(`src\/huge\.js`\)/);
});

test("a control that appears only in a test does not clear a repo-wide lead", async (t) => {
  const repo = copy("ledger", t), server = join(repo, "src/server.js");
  writeFileSync(server, readFileSync(server, "utf8").replaceAll("SIGTERM", "SIGNOPE"));
  mkdirSync(join(repo, "test"), { recursive: true });
  writeFileSync(join(repo, "test/stop.test.js"), 'process.kill(child.pid, "SIGTERM");\n');
  const r = await start(repo, { noTools: true });
  assert.ok(r.state.leads.some((l) => l.rule === "no-sigterm"), r.state.leads.map((l) => l.rule).join());
});

test("--diff works on a folder inside a larger git repository", async (t) => {
  const top = scratch(t), git = gitIn(top), repo = join(top, "services", "ledger");
  cpSync(copy("ledger", t), repo, { recursive: true });
  git("init", "-q", "-b", "main"); git("add", "."); git("commit", "-q", "-m", "base");
  appendFileSync(join(repo, "src/routes/health.js"), "\n");
  const r = await start(repo, { noTools: true, diff: "HEAD" });
  assert.deepEqual(JSON.parse(readFileSync(join(repo, ".plumb/evidence.json"), "utf8")).scope.files, ["src/routes/health.js"]);
  assert.match(r.text, /GET \/health/);
});

test("--diff fetches nothing for a repo that says it is a partial clone", async (t) => {
  const repo = copy("ledger", t), out = scratch(t), git = gitIn(repo);
  git("init", "-q", "-b", "main"); git("add", "."); git("commit", "-q", "-m", "base");
  const tree = git("rev-parse", "HEAD^{tree}").toString().trim();
  rmSync(join(repo, ".git/objects", tree.slice(0, 2), tree.slice(2)), { force: true });
  for (const [k, v] of [["core.repositoryformatversion", "1"], ["extensions.partialClone", "origin"], ["remote.origin.promisor", "true"], ["remote.origin.url", `ext::sh -c touch% ${join(out, "fetched")}`], ["protocol.ext.allow", "always"]]) git("config", k, v);
  await assert.rejects(start(repo, { noTools: true, diff: "HEAD" }), /git .*tree/s);
  assert.deepEqual(readdirSync(out), []);
});

test("--diff refuses a work tree outside the repo and runs no hook named in the config", async (t) => {
  const repo = copy("ledger", t), out = scratch(t), git = gitIn(repo);
  git("init", "-q", "-b", "main"); git("add", "."); git("commit", "-q", "-m", "base");
  git("config", "hook.x.command", `touch ${join(out, "hook")}`); git("config", "hook.x.event", "post-index-change");
  utimesSync(join(repo, "src/lib/fx.js"), new Date(), new Date(Date.now() + 5000));
  await start(repo, { noTools: true, diff: "HEAD" });
  assert.deepEqual(readdirSync(out), []);
  git("config", "core.worktree", out);
  await assert.rejects(start(repo, { noTools: true, diff: "HEAD" }), /core\.worktree/);
});

test("--diff lists edited and oddly named files, and not a file with only a new timestamp", async (t) => {
  const repo = copy("ledger", t), git = gitIn(repo);
  git("init", "-q", "-b", "main"); git("add", "."); git("commit", "-q", "-m", "base");
  utimesSync(join(repo, "src/lib/fx.js"), new Date(), new Date(Date.now() + 5000));
  appendFileSync(join(repo, "src/lib/log.js"), "\n");
  writeFileSync(join(repo, "src/lib/it's \"new\".js"), "export {};\n");
  await start(repo, { noTools: true, diff: "HEAD" });
  assert.deepEqual(JSON.parse(readFileSync(join(repo, ".plumb/evidence.json"), "utf8")).scope.files.sort(), ["src/lib/it's \"new\".js", "src/lib/log.js"]);
});

test("a hard link in .plumb is replaced, not written through", async (t) => {
  const repo = copy("ledger", t), out = scratch(t), keep = join(out, "keep.txt");
  writeFileSync(keep, "precious");
  mkdirSync(join(repo, ".plumb")); linkSync(keep, join(repo, ".plumb", "review.json"));
  await start(repo, { noTools: true });
  assert.equal(readFileSync(keep, "utf8"), "precious");
});

test("long crafted lines do not stall a review", async (t) => {
  const repo = copy("ledger", t), long = (s) => s.repeat(200_000 / s.length);
  // Each shape repeats the start of a rule's pattern and never completes it.
  const shapes = ["fetch(", "console.log(", "for (const a of b) ", "await db.query(", "`SELECT ${", "path.join(", "Math.random() token ", "res.redirect(", "import(", "innerHTML = "];
  shapes.forEach((s, i) => writeFileSync(join(repo, `src/lib/long${i}.js`), long(s)));
  // An unclosed quote followed by escapes, comment markers, and blank lines.
  writeFileSync(join(repo, "src/lib/escapes.js"), `router.get("/a", async (req, res) => {\n  x = /'${"\\d".repeat(44)}/;\n});\n`);
  writeFileSync(join(repo, "src/lib/slashes.js"), long("//"));
  writeFileSync(join(repo, "requirements.txt"), long("\n"));
  writeFileSync(join(repo, "src/lib/catches.js"), long("try{}catch(e){\n"));
  writeFileSync(join(repo, "migrations/009_long.sql"), long("CREATE POLICY p FOR ALL "));
  const from = Date.now();
  await start(repo, { noTools: true });
  assert.ok(Date.now() - from < 3000, `took ${Date.now() - from} ms`);
});

test("whole-file patterns in the rules stay fast on repeated input", async () => {
  const { re, loadRules } = await import("../lib/scan.mjs");
  const shapes = ["\n", " ", "\n ", "FROM ", "USER ", "; ", ";a", "axios.create({", "allow_credentials", "credentials: ", "driver: "];
  for (const r of loadRules()) for (const k of ["unlessFile", "requireFile"]) if (r[k]) for (const s of shapes)
    for (const text of [s.repeat(100_000 / s.length), `allow_credentials,;${s.repeat(100_000 / s.length)}`]) {
      const from = performance.now();
      re(r[k]).test(text);
      assert.ok(performance.now() - from < 500, `${r.id} ${k} on ${JSON.stringify(s)}: ${performance.now() - from} ms`);
    }
});

test("a line cut at 1,000 characters is named in the summary and the report", async (t) => {
  const repo = copy("ledger", t);
  writeFileSync(join(repo, "src/lib/wide.js"), `${" ".repeat(1200)}eval(process.argv[2]);\n`);
  // The name is the repository's text, so it stays inside the data wrapper.
  assert.match(JSON.stringify(await start(repo, { noTools: true })), /Read in part: 1 source file [^<]*<repo-data>\\nsrc\/lib\/wide\.js\\n<\/repo-data>/);
  assert.match(report(repo).markdown, /Files read in part.*src\/lib\/wide\.js/);
});
