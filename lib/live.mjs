// Live probes against a service the owner runs on their own machine. Loopback only; safe methods only
// (GET, HEAD) unless allowWrites; at most MAX requests, one at a time. Every confirmed result gets a .hurl
// file under .plumb/proofs/ the owner can replay with hurl, or read as plain HTTP.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isIP } from "node:net";
import { hash } from "./findings.mjs";

const MAX = 200, TIMEOUT = 3000;
const AUTHISH = /auth|session|login|admin|token|user|viewer|owner|protect|guard/i;
const PUBLIC = /(^|\/)(login|signin|signup|register|password|reset|forgot|health|healthz|ready|live|status|ping|webhooks?|callback|public|docs|openapi)(\/|$)/i;

export function assertLoopback(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new Error(`--live needs a URL such as http://127.0.0.1:8080, not "${raw}"`); }
  if (!/^https?:$/.test(u.protocol)) throw new Error("--live supports http and https only");
  const h = u.hostname.replace(/^\[|\]$/g, "");
  const ok = h === "localhost" || h === "::1" || (isIP(h) === 4 && h.startsWith("127."));
  if (!ok) throw new Error(`--live probes loopback addresses only (127.0.0.0/8, ::1, localhost); refused ${u.hostname}`);
  return u;
}

// A concrete path for a route pattern: parameters become 1.
const concrete = (p) => p.replace(/\{[^}*]+\*?\}/g, "1");
const keysOf = (body) => { try { const j = JSON.parse(body); return j && typeof j === "object" && !Array.isArray(j) ? Object.keys(j).sort().join(",") : Array.isArray(j) ? "[array]" : typeof j; } catch { return "not-json"; } };

export async function probe(base, inv, { allowWrites = false, root = null, fetchImpl = fetch } = {}) {
  const u = assertLoopback(base);
  const origin = u.origin;
  const sent = [], ledger = [], measured = [];
  const send = async (method, path, { headers = {}, body } = {}) => {
    if (sent.length >= MAX) return null;
    if (!allowWrites && !["GET", "HEAD"].includes(method)) throw new Error(`refusing ${method} without --allow-writes`);
    sent.push(`${method} ${path}`);
    try {
      const r = await fetchImpl(origin + path, { method, headers, body, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT) });
      const text = method === "HEAD" ? "" : (await r.text()).slice(0, 20_000);
      return { status: r.status, type: r.headers.get("content-type") || "", allow: r.headers.get("allow"), text, method, path, headers, body };
    } catch (e) { return { status: 0, error: e.name === "TimeoutError" ? "timeout" : e.message, method, path }; }
  };
  const proofs = [];
  const prove = (r, expect, m) => {
    const name = `${m.check.split(".")[1]}-${hash(`${r.method} ${r.path}`)}.hurl`;
    const hurl = `# plumb ${m.check}: ${m.problem}\n${r.method} ${origin}${r.path}\n${Object.entries(r.headers || {}).map(([k, v]) => `${k}: ${v}`).join("\n")}${r.body ? `\n\`\`\`\n${r.body}\n\`\`\`` : ""}\nHTTP ${r.status}\n# expected: ${expect}\n`;
    proofs.push([name, hurl.replace(/\n\n+/g, "\n")]);
    measured.push({ tool: "live", proofFile: `.plumb/proofs/${name}`, key: `${r.method} ${r.path}|${m.check}`, ...m });
  };

  // 1. An unknown route: 404, and the error shape the API uses.
  const miss = await send("GET", `/plumb-probe-${Date.now().toString(36)}`);
  const shapes = new Map();
  if (miss?.status) {
    ledger.push(`GET unknown route: ${miss.status}`);
    if (miss.status >= 200 && miss.status < 300) prove(miss, "404", { check: "contract.status-truthful", impact: "Minor", file: inv.entries[0]?.file || "", line: inv.entries[0]?.line || 1, problem: `An unknown path answers ${miss.status} instead of 404.`, fix: "Answer 404 for paths no route matches." });
    if (miss.status >= 400) shapes.set(keysOf(miss.text), [`GET unknown → ${miss.status}`]);
  } else { ledger.push(`unreachable: ${miss?.error || "no answer"}; no further probes`); return { base: origin, ledger, measured, sent }; }

  // 2. Each route with no credentials.
  const routes = inv.entries.filter((e) => (e.kind === "route" || e.kind === "webhook") && e.path.startsWith("/") && !e.path.includes("*"));
  const byPath = new Map();
  for (const e of routes) (byPath.get(e.path) || byPath.set(e.path, []).get(e.path)).push(e);
  for (const [path, es] of byPath) {
    const get = es.find((e) => e.method === "GET" || e.method === "ANY");
    const p = concrete(path);
    if (get) {
      const r = await send("GET", p);
      if (!r?.status) continue;
      ledger.push(`GET ${p} without credentials: ${r.status}`);
      const guarded = (get.guards || []).some((g) => AUTHISH.test(g));
      if (r.status >= 200 && r.status < 300 && guarded && !PUBLIC.test(path))
        prove(r, "401 or 403", { check: "access.function-guard", impact: "Blocker", file: get.file, line: get.line, problem: `GET ${path} carries ${get.guards.filter((g) => AUTHISH.test(g)).join(", ")} in code but answered ${r.status} to a request with no credentials.`, fix: "Make the guard stop the request (return or throw) before the handler runs, and add a test that calls the route without credentials." });
      if (r.status >= 200 && r.status < 300 && /json/.test(r.type) && /^\{\s*"(error|errors)"\s*:/.test(r.text.trim()))
        prove(r, "4xx or 5xx", { check: "contract.status-truthful", impact: "Major", file: get.file, line: get.line, problem: `GET ${path} answered ${r.status} with an error body.`, fix: "Send the matching 4xx or 5xx status with the error body." });
      if (r.status >= 400) (shapes.get(keysOf(r.text)) || shapes.set(keysOf(r.text), []).get(keysOf(r.text))).push(`GET ${p} → ${r.status}`);
      // Oversize page size on a list route.
      if (r.status >= 200 && r.status < 300 && /json/.test(r.type) && !/\{/.test(path)) {
        const big = await send("GET", `${p}${p.includes("?") ? "&" : "?"}limit=100000`);
        if (big?.status >= 200 && big.status < 300) {
          let n = 0; try { const j = JSON.parse(big.text); n = Array.isArray(j) ? j.length : Array.isArray(j?.data) ? j.data.length : Array.isArray(j?.items) ? j.items.length : 0; } catch {}
          ledger.push(`GET ${p}?limit=100000: ${big.status}, ${n} items`);
          if (n > 1000) prove(big, "a capped page", { check: "contract.page-size-capped", impact: "Major", file: get.file, line: get.line, problem: `GET ${path}?limit=100000 returned ${n} items: the page size is not capped.`, fix: "Clamp limit to a maximum (for example 100) and return a cursor for the next page." });
        }
      }
    } else {
      // Only non-safe methods here: a GET should answer 405 with Allow.
      const r = await send("GET", p);
      if (!r?.status) continue;
      ledger.push(`GET ${p} (route takes ${es.map((e) => e.method).join(", ")}): ${r.status}${r.allow ? `, Allow: ${r.allow}` : ""}`);
      if (r.status === 405 && !r.allow) prove(r, "405 with Allow", { check: "contract.status-truthful", impact: "Minor", file: es[0].file, line: es[0].line, problem: `GET ${path} answers 405 without an Allow header.`, fix: "Send Allow with the methods the route takes (RFC 9110 §15.5.6)." });
      if (r.status >= 400) (shapes.get(keysOf(r.text)) || shapes.set(keysOf(r.text), []).get(keysOf(r.text))).push(`GET ${p} → ${r.status}`);
    }
    // Malformed and wrong-type bodies, only when writes are allowed.
    if (allowWrites) for (const e of es.filter((x) => ["POST", "PUT", "PATCH"].includes(x.method))) {
      for (const [label, headers, body] of [["malformed JSON", { "content-type": "application/json" }, "{"], ["text/plain body", { "content-type": "text/plain" }, "x"]]) {
        const r = await send(e.method, p, { headers, body });
        if (!r?.status) continue;
        ledger.push(`${e.method} ${p} with ${label}: ${r.status}`);
        if (r.status >= 500) prove(r, "400 or 415", { check: "contract.input-schema-first", impact: "Major", file: e.file, line: e.line, problem: `${e.method} ${path} with ${label} answered ${r.status}: input is not checked before use.`, fix: "Parse and validate the body first; answer 400 (malformed) or 415 (wrong media type)." });
        if (r.status >= 400 && r.status < 500) (shapes.get(keysOf(r.text)) || shapes.set(keysOf(r.text), []).get(keysOf(r.text))).push(`${e.method} ${p} → ${r.status}`);
      }
    }
  }
  if (shapes.size > 1) {
    const all = [...shapes].map(([k, v]) => `${k} (${v.slice(0, 2).join("; ")})`);
    measured.push({ tool: "live", check: "contract.error-shape-one", impact: "Minor", file: routes[0]?.file || "", line: routes[0]?.line || 1, key: `shapes|${[...shapes.keys()].sort().join("/")}`,
      problem: `Error responses come in ${shapes.size} shapes: ${all.join(" | ")}.`, fix: "Use one error body for every error (for example RFC 9457 problem details), including 404 and 405 from the router." });
  }
  ledger.push(`${sent.length} requests sent (${[...new Set(sent.map((s) => s.split(" ")[0]))].join(", ")})${allowWrites ? "" : "; no writes: pass --allow-writes to probe POST, PUT and PATCH"}`);
  if (root && proofs.length) { mkdirSync(join(root, ".plumb", "proofs"), { recursive: true }); for (const [n, t] of proofs) writeFileSync(join(root, ".plumb", "proofs", n), t); }
  return { base: origin, ledger, measured, sent };
}
