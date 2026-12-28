import test from "node:test";
import assert from "node:assert/strict";
import { parseChecks, loadChecks, lookup, brief, STEPS, IMPACTS, BASIS_CAP, lower } from "../lib/checks.mjs";

test("the catalogue parses with no errors and covers all seven steps", () => {
  const c = loadChecks();
  assert.deepEqual(c.errors, []);
  assert.ok(c.byId.size >= 70, `only ${c.byId.size} checks`);
  for (const s of STEPS) assert.ok([...c.byId.values()].some((x) => x.step === s), `no checks for ${s}`);
  for (const s of STEPS) assert.match(c.intros.get(s), /^Step \d of 7\./);
});

test("a malformed check line is an error, not a silent skip", () => {
  const { checks, errors } = parseChecks("- `effects.x` [all] [max Huge] [Research] [code] Rule. Breaks: b. Source: references/effects.md \"Timeouts\"\n- `effects.y` [all] [max Major] [Research] [code] Rule with no breaks. Source: references/effects.md \"Timeouts\"", "t.md");
  assert.equal(checks.length, 0);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /impact "Huge"/);
  assert.match(errors[1], /no Breaks:/);
});

test("caps: Guide is Minor, Draft is Polish, lower picks the lower", () => {
  assert.equal(BASIS_CAP.Guide, "Minor");
  assert.equal(BASIS_CAP.Draft, "Polish");
  assert.equal(BASIS_CAP.Spec, undefined);
  assert.equal(lower("Blocker", "Major"), "Major");
  assert.equal(lower("Minor", "Major"), "Minor");
  assert.deepEqual(IMPACTS, ["Blocker", "Major", "Minor", "Polish"]);
});

test("lookup by id prints the rule and its source section; by words finds sections", () => {
  const t = lookup("effects.outbound-timeout");
  assert.match(t, /effects\.outbound-timeout \[all\] \[max Major\]/);
  assert.match(t, /## Timeouts \(references\/effects\.md\)/);
  assert.match(lookup("webhook signature"), /references\/access\.md/);
  assert.match(lookup("zzzqqq"), /Nothing in references/);
});

test("brief names the checks for what is being built", () => {
  const t = brief("webhook receiver");
  assert.match(t, /access\.webhook-signature/);
  assert.match(t, /effects\.consumer-dedupe/);
});

test("lookup takes a full check id, its slug, or a report finding id", async () => {
  const { lookup } = await import("../lib/checks.mjs");
  for (const q of ["contract.page-size-capped", "page-size-capped", "page-size-capped-c65dcd09bd"])
    assert.match(lookup(q), /^contract\.page-size-capped \[/, q);
});

test("check slugs are unique across steps, so lookup by slug is unambiguous", async () => {
  const { loadChecks } = await import("../lib/checks.mjs");
  const slugs = [...loadChecks().byId.keys()].map((k) => k.split(".")[1]);
  assert.deepEqual(slugs.filter((s, i) => slugs.indexOf(s) !== i), []);
});

test("brief includes checks for platforms the caller names, with no repo to detect them from", async () => {
  const { brief } = await import("../lib/checks.mjs");
  assert.match(brief("stripe subscription checkout"), /access\.price-from-server/);
  assert.match(brief("stripe subscription checkout"), /access\.fulfil-from-webhook/);
  assert.match(brief("ai summary endpoint"), /access\.paid-call-unmetered/);
  assert.match(brief("supabase table"), /access\.rls-enabled/);
  assert.match(brief("durable object"), /effects\.do-key-growth/);
});

test("brief covers deployment, accounts and agents", () => {
  for (const [ask, id] of [["dockerfile", "surface.container-root"], ["github workflow", "surface.ci-untrusted-code"], ["password reset", "access.recovery-token-once"], ["logout", "access.session-ended-on-server"],
    ["file download", "access.path-from-input"], ["oauth callback", "access.redirect-allowlist"], ["agent tool", "access.agent-tools-bounded"], ["search endpoint", "data.sql-parameterised"], ["websocket", "access.csrf-defence"]])
    assert.ok(brief(ask).includes(`[${id}]`), `${ask}: ${id}`);
});
