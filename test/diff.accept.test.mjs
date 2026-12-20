import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { start } from "../lib/review.mjs";
import { copy } from "./helpers.mjs";
import { loadOperators, applyOperators } from "../evals/mutate.mjs";

test("--diff limits entries and leads to what changed since the base ref", async (t) => {
  const dir = copy("ledger", t);
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { stdio: "pipe", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" } });
  git("init", "-q", "-b", "main"); git("add", "."); git("commit", "-q", "-m", "base");
  applyOperators(dir, loadOperators().filter((o) => ["mailer-no-timeout", "transfers-unbounded"].includes(o.id)));
  git("add", "."); git("commit", "-q", "-m", "change");
  const r = await start(dir, { noTools: true, diff: "HEAD~1" });
  const ev = JSON.parse(readFileSync(join(dir, ".plumb/evidence.json"), "utf8"));
  assert.deepEqual(ev.scope.files.sort(), ["src/lib/mailer.js", "src/routes/transfers.js"]);
  assert.ok(ev.entries.every((e) => e.file === "src/routes/transfers.js"), ev.entries.map((e) => e.file).join());
  assert.equal(r.state.leads.length, 2);
  assert.match(r.text, /Diff mode against HEAD~1: 2 changed files/);
  void writeFileSync; void rmSync;
});
