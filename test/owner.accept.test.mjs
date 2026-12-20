import test from "node:test";
import assert from "node:assert/strict";
import { copy } from "./helpers.mjs";
import { Repo } from "../lib/files.mjs";
import { buildInventory, effectsOf, regionLines } from "../lib/inventory.mjs";
import { start, step, report } from "../lib/review.mjs";
import { STEPS } from "../lib/checks.mjs";

test("studio is detected as Supabase, payments and model APIs, with its platforms", () => {
  const inv = buildInventory(new Repo(copy("studio")));
  for (const t of ["supabase", "postgres", "payments", "llm", "http"]) assert.ok(inv.targets.includes(t), t);
  assert.deepEqual(inv.platforms, ["Vercel", "Supabase", "Stripe", "Anthropic"]);
  assert.ok(inv.entries.some((e) => e.kind === "webhook" && e.path === "/api/webhooks/stripe"));
});

test("model and payment SDK calls are outbound calls, not database writes", () => {
  const fx = effectsOf([
    { file: "a.ts", line: 1, text: "const m = await anthropic.messages.create({ model, max_tokens: 1024, messages })" },
    { file: "a.ts", line: 2, text: "const s = await stripe.checkout.sessions.create({ mode: 'subscription' })" },
    { file: "a.ts", line: 3, text: "await admin.from('summaries').insert({ owner, body })" },
  ]);
  assert.deepEqual(fx.write, ["a.ts:3"]);
  assert.deepEqual(fx.outbound, ["a.ts:1", "a.ts:2"]);
  const repo = new Repo(copy("studio"));
  const e = buildInventory(repo).entries.find((x) => x.path === "/api/summaries");
  assert.equal(effectsOf(regionLines(repo, e)).write.length, 1);
});

test("owner checks are listed for the owner with the platforms found, not as unchecked", async (t) => {
  const dir = copy("studio", t);
  await start(dir, { noTools: true });
  step(dir, { guards: ["requireUser"] });
  for (const name of STEPS.slice(1)) step(dir, name === "redteam" ? { summary: "Meeting summaries sold by subscription, on Vercel and Supabase, with a Stripe webhook." } : {});
  const r = report(dir);
  assert.match(r.markdown, /## For the owner\n\nSettings no repository shows\. Platforms found: Vercel, Supabase, Stripe, Anthropic\./);
  for (const id of ["surface.spend-cap", "surface.rollback-ready", "data.restore-drill"]) {
    assert.ok(r.json.coverage.owner.includes(id), id);
    assert.ok(!r.json.coverage.unchecked.includes(id), `${id} listed as unchecked`);
  }
});

test("an owner check the review clears (the profile records it) leaves the owner list", async (t) => {
  const dir = copy("studio", t);
  await start(dir, { noTools: true });
  step(dir, { guards: ["requireUser"], clear: ["surface.spend-cap"] });
  const r = report(dir);
  assert.ok(!r.json.coverage.owner.includes("surface.spend-cap"));
  assert.ok(r.json.coverage.cleared.includes("surface.spend-cap"));
});
