import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { serve, compactFor, confine } from "../lib/mcp.mjs";
import { copy } from "./helpers.mjs";
import { dirname, basename } from "node:path";

function session(cwd) {
  const input = new PassThrough(), output = new PassThrough();
  const done = serve({ input, output, log: () => {}, cwd });
  const pending = new Map();
  let buf = "";
  output.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); pending.get(m.id)?.(m); } });
  let id = 0;
  const call = (method, params) => new Promise((r) => { const n = ++id; pending.set(n, r); input.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n"); });
  return { call, close: () => { input.end(); return done; } };
}

test("initialize, tools/list and a review loop over stdio", async (t) => {
  const dir = copy("kiosk", t);
  const s = session(dirname(dir));
  const init = await s.call("initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "claude-code" } });
  assert.equal(init.result.serverInfo.name, "plumb");
  const list = await s.call("tools/list", {});
  for (const tool of list.result.tools) assert.ok(!JSON.stringify(tool.inputSchema).includes("$ref") && !JSON.stringify(tool.inputSchema).includes("oneOf"), tool.name);
  const st = await s.call("tools/call", { name: "review_start", arguments: { repo: basename(dir), no_tools: true } });
  assert.match(st.result.content[0].text, /step 1 of 7: surface/);
  const step = await s.call("tools/call", { name: "review_step", arguments: { repo: basename(dir), guards: [] } });
  assert.match(step.result.content[0].text, /step 2 of 7/);
  const src = await s.call("tools/call", { name: "source", arguments: { repo: basename(dir), where: "src/index.ts:1-3" } });
  assert.match(src.result.content[0].text, /^<repo-data file="src\/index\.ts">/);
  const out = await s.call("tools/call", { name: "review_start", arguments: { repo: "/etc" } });
  assert.equal(out.result.isError, true);
  const bad = await s.call("tools/call", { name: "nope", arguments: {} });
  assert.equal(bad.error.code, -32602);
  const v = await s.call("ping", { _meta: { "io.modelcontextprotocol/protocolVersion": "1999-01-01" } });
  assert.equal(v.error.code, -32022);
  await s.close();
});

test("packet size follows the client; confine refuses escapes", () => {
  assert.equal(compactFor("claude-code"), false);
  assert.equal(compactFor("some-small-runner"), true);
  assert.throws(() => confine("../..", "/tmp"), /inside the working directory/);
});
