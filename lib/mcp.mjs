// `plumb mcp`: a stdio MCP server with no dependency. Newline-delimited JSON-RPC 2.0, dual-era like
// loupe's: legacy clients open with `initialize`; modern clients (2026-07-28) send the version in each
// request's _meta and may call server/discover. stdout carries protocol only; logs go to stderr. Tool
// schemas are flat (no $ref, oneOf or unions) and descriptions short, because small models read all of it.
import { createInterface } from "node:readline";
import { resolve, sep } from "node:path";
import { existsSync, statSync, realpathSync } from "node:fs";
import { VERSION, start, step, current, report, verify, verdict, source, status } from "./review.mjs";
import { lookup, brief } from "./checks.mjs";

const MODERN = ["2026-07-28"], LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const SUPPORTED = [...MODERN, ...LEGACY];
const V = "io.modelcontextprotocol/protocolVersion";
const INFO = { name: "plumb", version: VERSION };
const INSTRUCTIONS = "plumb reviews an API or backend repo in seven steps. Call review_start with the repo folder. Each result says what to send next: read the code it points at, then call review_step with your answer for that step. Refused items come back with the reason; fix and resend only those. After the last step call review_verify, answer each packet with review_verdict, then call review_report and show the user the report. Use source to read files and lookup to read the rule behind a check id.";
const LARGE_CONTEXT_CLIENTS = ["claude-code", "claude-ai", "claude desktop", "cursor", "codex", "gemini-cli", "vscode", "copilot", "windsurf", "zed", "cline", "continue"];
export const compactFor = (client) => !(client && LARGE_CONTEXT_CLIENTS.some((c) => client.toLowerCase().includes(c)));

class UserError extends Error {}
// The repo must be inside the working directory the server was started in.
export function confine(p, cwd = process.cwd()) {
  const abs = resolve(cwd, String(p || "."));
  if (abs !== cwd && !abs.startsWith(cwd + sep)) throw new UserError(`repo must be inside the working directory (${cwd}); got ${p}`);
  if (!existsSync(abs) || !statSync(abs).isDirectory()) throw new UserError(`${p} is not a folder`);
  // A link inside the working directory can point anywhere: compare where it really leads.
  const real = realpathSync(abs), base = realpathSync(cwd);
  if (real !== base && !real.startsWith(base + sep)) throw new UserError(`repo must be inside the working directory (${cwd}); ${p} links outside it`);
  return abs;
}

const S = (description, extra = {}) => ({ type: "string", description, ...extra });
const B = (description) => ({ type: "boolean", description });
const A = (description, items = { type: "string" }) => ({ type: "array", description, items });
const FINDING = { type: "object", properties: {
  check: S("Check id from the step"), where: S("path:line"), quote: S("Text copied from that line, 8+ characters"),
  problem: S("What is wrong, as a fact"), fix: S("What to change"), impact: S("Blocker, Major, Minor or Polish"),
  proof: S("Traced, Pattern, Absent or Proven"), scenario: S("Request or sequence, and the wrong outcome (Major and Blocker)"),
  trace: A("Traced: hops \"path:line quote\" from entry point to sink"), searched: A("Absent: identifiers you searched for"),
  cause: S("Optional root-cause key; findings sharing it merge"), lead: S("Optional lead id this finding confirms"),
  evidence: S("Proven: an M id or a command to rerun"),
} };
const LEAD = { type: "object", properties: { id: S("Lead id, such as L3"), verdict: S("confirmed or rejected"), why: S("Rejected: what in the code makes it safe"), finding: FINDING } };
const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const TOOLS = [
  { name: "review_start", description: "Start a backend review of a repo folder. Builds the inventory and returns step 1.",
    inputSchema: { type: "object", properties: { repo: S("Repo folder, inside the working directory"), compact: B("Smaller packets for a context window under 100k tokens"),
      no_tools: B("Do not run gitleaks or other installed tools"), network: B("Allow osv-scanner to query OSV.dev (sends package names)"),
      diff: S("Review only what changed since this git ref"), live: S("Probe a running copy at a loopback URL such as http://127.0.0.1:8080"), allow_writes: B("Let live probes send POST, PUT and PATCH") }, required: ["repo"] },
    annotations: { title: "Start a backend review", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } },
  { name: "review_step", description: "Send your answer for the current step. Returns what was recorded, what was refused and why, and the next step.",
    inputSchema: { type: "object", properties: { repo: S("Repo folder"), findings: A("Findings; empty if none", FINDING), leads: A("Answers to this step's leads", LEAD),
      clear: A("Check ids examined and found fine"), read: A("Entry ids you read, such as R3"), guards: A("Surface step: the repo's guard identifiers"),
      kept: A("Surface step: kept candidates that are not real tradeoffs", { type: "object", properties: { id: S("K id"), verdict: S("kept or not"), why: S("Why not") } }),
      entries: A("Surface step: entry points the inventory missed", { type: "object", properties: { method: S("Method"), path: S("Path"), where: S("path:line"), quote: S("Text on that line") } }),
      summary: S("Redteam step: what the system is and its worst risks"), trust: A("Redteam step: trust boundaries"), questions: A("Redteam step: up to 5 questions for the owner"), assumptions: A("Redteam step: assumptions") }, required: ["repo"] },
    annotations: { title: "Submit one review step", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } },
  { name: "review_current", description: "Print the current step again.", inputSchema: { type: "object", properties: { repo: S("Repo folder") }, required: ["repo"] }, annotations: { title: "Current step", ...RO } },
  { name: "review_verify", description: "After the last step: second-look packets for each Blocker and Major.", inputSchema: { type: "object", properties: { repo: S("Repo folder") }, required: ["repo"] }, annotations: { title: "Verification packets", ...RO } },
  { name: "review_verdict", description: "Record second-look verdicts: confirmed, refuted or unsure, with what you read.",
    inputSchema: { type: "object", properties: { repo: S("Repo folder"), verdicts: A("Verdicts", { type: "object", properties: { id: S("Finding id"), verdict: S("confirmed, refuted or unsure"), why: S("What you read, with path:line"), where: S("Refuted only: path:line of the defence you found"), quote: S("Refuted only: text copied from that line") } }) }, required: ["repo", "verdicts"] },
    annotations: { title: "Record verdicts", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: "review_report", description: "Write the report to <repo>/.plumb/report.md and return it.", inputSchema: { type: "object", properties: { repo: S("Repo folder"), sarif: B("Also write report.sarif") }, required: ["repo"] },
    annotations: { title: "Write the report", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: "source", description: "Read numbered lines of a repo file: \"path\", \"path:40\" or \"path:40-90\".", inputSchema: { type: "object", properties: { repo: S("Repo folder"), where: S("path[:line[-line]]") }, required: ["repo", "where"] }, annotations: { title: "Read source", ...RO } },
  { name: "lookup", description: "Read a check and the source it rests on, by check id or a few words.", inputSchema: { type: "object", properties: { query: S("Check id or words") }, required: ["query"] }, annotations: { title: "Look up a rule", ...RO } },
  { name: "brief", description: "Before building something, list the checks it must pass.", inputSchema: { type: "object", properties: { query: S("What is being built, such as \"webhook receiver\"") }, required: ["query"] }, annotations: { title: "Brief before building", ...RO } },
];

export function serve({ input = process.stdin, output = process.stdout, log = (m) => process.stderr.write(`plumb mcp: ${m}\n`), cwd = process.cwd() } = {}) {
  let client = null;
  const inflight = new Set(), cancelled = new Set();
  const send = (m) => output.write(JSON.stringify(m) + "\n");
  const reply = (id, result) => { if (!cancelled.has(id)) send({ jsonrpc: "2.0", id, result }); cancelled.delete(id); };
  const fail = (id, code, message, data) => send({ jsonrpc: "2.0", id, error: { code, message, ...(data ? { data } : {}) } });
  const text = (t, isError = false) => ({ resultType: "complete", content: [{ type: "text", text: t }], isError });

  async function call(name, a) {
    if (name === "lookup") return lookup(String(a.query || ""));
    if (name === "brief") return brief(String(a.query || ""));
    const repo = confine(a.repo, cwd);
    if (name === "review_start") {
      const compact = a.compact === undefined ? compactFor(client) : a.compact === true || a.compact === "true";
      return (await start(repo, { compact, noTools: !!a.no_tools, network: !!a.network, diff: a.diff, live: a.live, allowWrites: !!a.allow_writes })).text;
    }
    if (name === "review_step") { const { repo: _r, ...rest } = a; return step(repo, rest).text; }
    if (name === "review_current") return current(repo);
    if (name === "review_verify") return verify(repo).text;
    if (name === "review_verdict") return verdict(repo, a.verdicts || []).text;
    if (name === "review_report") { const r = report(repo, { sarif: !!a.sarif }); return `${r.markdown}\nWritten: ${r.files.join(", ")}`; }
    if (name === "source") return source(repo, String(a.where || ""));
    return status(repo);
  }

  async function onMessage(m) {
    if (!m || m.jsonrpc !== "2.0" || typeof m.method !== "string") { if (m && m.id !== undefined && !("result" in m || "error" in m)) fail(m.id ?? null, -32600, "Invalid request"); return; }
    const isRequest = m.id !== undefined && m.id !== null;
    if (!isRequest) { if (m.method === "notifications/cancelled" && m.params?.requestId !== undefined) cancelled.add(m.params.requestId); return; }
    const p = m.params || {}, meta = p._meta || {};
    if (meta[V] && !SUPPORTED.includes(meta[V])) return fail(m.id, -32022, "Unsupported protocol version", { supported: SUPPORTED, requested: meta[V] });
    switch (m.method) {
      case "initialize": {
        const v = LEGACY.includes(p.protocolVersion) ? p.protocolVersion : LEGACY[0];
        if (typeof p.clientInfo?.name === "string") client = p.clientInfo.name;
        return reply(m.id, { protocolVersion: v, capabilities: { tools: {} }, serverInfo: INFO, instructions: INSTRUCTIONS });
      }
      case "server/discover":
        return reply(m.id, { resultType: "complete", supportedVersions: SUPPORTED, capabilities: { tools: {} }, _meta: { "io.modelcontextprotocol/serverInfo": INFO }, instructions: INSTRUCTIONS });
      case "ping": return reply(m.id, {});
      case "tools/list": return reply(m.id, { resultType: "complete", tools: TOOLS });
      case "tools/call": {
        if (!TOOLS.some((t) => t.name === p.name)) return fail(m.id, -32602, `Unknown tool: ${p.name}. Tools: ${TOOLS.map((t) => t.name).join(", ")}`);
        let args = p.arguments || {};
        if (typeof args === "string") try { args = JSON.parse(args); } catch { args = {}; }
        try { return reply(m.id, text(await call(p.name, args))); }
        catch (e) {
          if (e instanceof UserError || /^No review in|--live|not a folder|catalogue errors/.test(e.message)) return reply(m.id, text(e.message, true));
          log(e.stack || e.message);
          return reply(m.id, text(`plumb hit an internal error: ${e.message}. Try the call again; if it repeats, report it.`, true));
        }
      }
      default: return fail(m.id, -32601, `Method not found: ${m.method}`);
    }
  }

  return new Promise((done) => {
    const rl = createInterface({ input, crlfDelay: Infinity });
    rl.on("line", (line) => {
      if (!line.trim()) return;
      let m;
      try { m = JSON.parse(line); } catch { return fail(null, -32700, "Parse error"); }
      if (Array.isArray(m)) return fail(null, -32600, "Batches are not supported");
      const job = onMessage(m).catch((e) => { log(e.stack || e.message); if (m.id != null) fail(m.id, -32603, "Internal error"); }).finally(() => inflight.delete(job));
      inflight.add(job);
    });
    rl.on("close", async () => { await Promise.allSettled([...inflight]); done(); });
  });
}
