import test from "node:test";
import assert from "node:assert/strict";
import { checkSources } from "../tools/check-sources.mjs";
import { allSections } from "../lib/checks.mjs";

test("every check cites a section that exists and carries a Verified line", () => {
  assert.deepEqual(checkSources(), []);
});

test("reference sections carry dated, linked Verified lines", () => {
  const secs = allSections().filter((s) => !s.file.startsWith("references/checks/") && s.level === 2 && s.file !== "references/profile-template.md");
  const bare = secs.filter((s) => s.text && !/^Verified: \d{4}-\d{2}-\d{2} https?:\/\//m.test(s.text)).map((s) => `${s.file} "${s.heading}"`);
  assert.deepEqual(bare, []);
});

test("docs/checks.md matches the catalogue", async () => {
  const { render } = await import("../tools/gen-checks.mjs");
  const { readFileSync } = await import("node:fs");
  assert.equal(readFileSync(new URL("../docs/checks.md", import.meta.url), "utf8"), render(), "run node tools/gen-checks.mjs");
});
