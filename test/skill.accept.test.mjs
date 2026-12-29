import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./helpers.mjs";

const skill = readFileSync(join(ROOT, "SKILL.md"), "utf8");
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const plugin = JSON.parse(readFileSync(join(ROOT, ".claude-plugin/plugin.json"), "utf8"));
const market = JSON.parse(readFileSync(join(ROOT, ".claude-plugin/marketplace.json"), "utf8"));

test("SKILL.md is under 8,000 bytes", () => assert.ok(statSync(join(ROOT, "SKILL.md")).size < 8000));

test("frontmatter has only name and a single-line description safe for YAML", () => {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(skill);
  assert.ok(m);
  const lines = m[1].split("\n");
  assert.deepEqual(lines.map((l) => l.split(":")[0]), ["name", "description"]);
  const d = lines[1].slice("description: ".length);
  assert.ok(!d.includes(": ") && !d.includes(" #") && !/^["'[{>|*&!%@`]/.test(d), "description needs quoting in YAML");
  // The Agent Skills spec (agentskills.io/specification) allows 1,024 characters.
  assert.ok(d.length > 0 && d.length <= 1024, `description ${d.length} chars`);
  assert.equal(lines[0], "name: plumb");
});

test("versions agree across package.json, plugin.json and marketplace.json", () => {
  assert.equal(plugin.version, pkg.version);
  assert.equal(market.plugins[0].version, pkg.version);
  assert.equal(plugin.name, "plumb");
});

test("the package ships what the skill points at and has no runtime dependencies", () => {
  assert.equal(pkg.dependencies, undefined);
  for (const p of ["bin", "lib", "rules", "references", "SKILL.md", "tools.lock.json"]) assert.ok(pkg.files.includes(p), p);
  for (const ref of skill.matchAll(/`(references\/[\w/.-]+\.md)`/g)) assert.ok(statSync(join(ROOT, ref[1])), ref[1]);
});

test("every MCP tool the skill names exists", async () => {
  const mcp = readFileSync(join(ROOT, "lib/mcp.mjs"), "utf8");
  for (const n of ["review_start", "review_step", "review_verify", "review_verdict", "review_report", "source", "lookup", "brief"]) assert.ok(mcp.includes(`name: "${n}"`), n);
});

test("the npm tarball holds only what the package needs", async () => {
  const { execFileSync } = await import("node:child_process");
  const [pack] = JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: ROOT, encoding: "utf8" }));
  const paths = pack.files.map((f) => f.path);
  const stray = paths.filter((p) => !/^(bin|lib|rules|references)\/|^(SKILL\.md|tools\.lock\.json|LICENSE|README\.md|package\.json)$/.test(p));
  assert.deepEqual(stray, []);
  assert.ok(!paths.some((p) => /private|\.plumb\//.test(p)), "private files in the tarball");
});
