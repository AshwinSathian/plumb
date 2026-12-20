// A small router over node:http: method + path patterns, middleware chains, JSON helpers.
export class Router {
  constructor() { this.routes = []; }
  add(method, pattern, handlers) {
    const keys = [];
    const re = new RegExp("^" + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return "([^/]+)"; }) + "$");
    this.routes.push({ method, re, keys, handlers });
  }
  get(p, ...h) { this.add("GET", p, h); }
  post(p, ...h) { this.add("POST", p, h); }
  put(p, ...h) { this.add("PUT", p, h); }
  delete(p, ...h) { this.add("DELETE", p, h); }

  async handle(req, res) {
    const url = new URL(req.url, "http://localhost");
    const matches = this.routes.filter((r) => r.re.test(url.pathname));
    if (!matches.length) return res.status(404).json({ error: { code: "not_found", message: "No such route" } });
    const route = matches.find((r) => r.method === req.method);
    if (!route) {
      res.set("Allow", matches.map((r) => r.method).join(", "));
      return res.status(405).json({ error: { code: "method_not_allowed", message: `Use ${matches.map((r) => r.method).join(" or ")}` } });
    }
    const m = route.re.exec(url.pathname);
    req.params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    req.query = url.searchParams;
    for (const h of route.handlers) {
      await h(req, res);
      if (res.writableEnded) return;
    }
  }
}

export function decorate(res) {
  res.status = (code) => { res.statusCode = code; return res; };
  res.set = (name, value) => { res.setHeader(name, value); return res; };
  res.json = (body) => {
    if (!res.hasHeader("Content-Type")) res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(body));
  };
  return res;
}
