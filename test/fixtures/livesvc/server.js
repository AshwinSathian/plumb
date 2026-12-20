import { createServer } from "node:http";

const table = [];
const app = {
  get: (path, ...h) => table.push(["GET", path, h]),
  post: (path, ...h) => table.push(["POST", path, h]),
};

// requireAuth is wired in but only sets a header: it never stops the request.
function requireAuth(req, res) {
  if (!req.headers.authorization) res.setHeader("WWW-Authenticate", "Bearer");
}
const json = (res, status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };

app.get("/api/items", requireAuth, (req, res) => json(res, 200, { data: [{ id: 1 }] }));
app.post("/api/items", requireAuth, (req, res) => {
  let b = "";
  req.on("data", (c) => (b += c));
  // Parses before checking anything: a malformed body becomes a 500.
  req.on("end", () => { try { json(res, 201, JSON.parse(b)); } catch { res.writeHead(500); res.end("crash"); } });
});
app.get("/api/report", requireAuth, (req, res) => json(res, 200, { error: "report not ready" }));
app.post("/api/jobs", requireAuth, (req, res) => json(res, 202, { queued: true }));

export function listen(port = 0) {
  const seen = [];
  const server = createServer((req, res) => {
    seen.push(req.method);
    const path = req.url.split("?")[0];
    const hit = table.find(([m, p]) => m === req.method && p === path);
    if (hit) {
      try { for (const h of hit[2]) if (!res.writableEnded) h(req, res); } catch { res.writeHead(500); res.end("crash"); }
      return;
    }
    if (table.some(([, p]) => p === path)) { res.writeHead(405); return res.end(); }
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
  });
  return new Promise((r) => server.listen(port, "127.0.0.1", () => r({ server, seen, port: server.address().port })));
}
