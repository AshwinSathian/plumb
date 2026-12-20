import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { ROOT, copy } from "./helpers.mjs";
import { loadChecks } from "../lib/checks.mjs";
import { loadOperators } from "../evals/mutate.mjs";

const readme = readFileSync(join(ROOT, "README.md"), "utf8");
const bin = join(ROOT, "bin", "plumb.mjs");

test("every plumb-audit command in the README runs (help-only for the loop and the server)", (t) => {
  const repo = copy("ledger", t);
  const cmds = [...readme.matchAll(/plumb-audit@1 ([^`"\n#]+?)(?=\s*(?:`|"|#|\n))/g)].map((m) => m[1].trim());
  assert.ok(cmds.length >= 5, `found ${cmds.length} commands`);
  for (const c of cmds) {
    const argv = c.match(/"[^"]*"|\S+/g).map((a) => a.replace(/^"|"$/g, ""));
    if (["mcp", "review"].includes(argv[0])) { assert.match(execFileSync("node", [bin, "--help"], { encoding: "utf8" }), new RegExp(`plumb ${argv[0]}`)); continue; }
    execFileSync("node", [bin, ...argv], { cwd: repo, encoding: "utf8", timeout: 30_000 });
  }
});

test("counts in the README match the repo", () => {
  assert.ok(readme.includes(`The ${loadChecks().byId.size} checks`), "check count");
  assert.ok(readme.includes(`${loadOperators().length} operators`), "operator count");
});

test("--version prints only the version", () => {
  assert.equal(execFileSync("node", [bin, "--version"], { encoding: "utf8" }).trim(), JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version);
});
