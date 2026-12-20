import { requireAuth } from "../lib/guards.js";
import { readJson } from "../lib/body.js";
import { assertPublicUrl } from "../lib/net.js";

export default function mount(router) {
  router.post("/v1/link-previews", requireAuth, async (req, res) => {
    const body = await readJson(req, res, 2048);
    if (!body) return;
    let target;
    try {
      target = await assertPublicUrl(body.url);
    } catch (err) {
      return res.status(err.status || 400).json({ error: { code: "bad_url", message: err.message } });
    }
    const page = await fetch(target, { redirect: "manual", signal: AbortSignal.timeout(4000) }).catch(() => null);
    if (!page || !page.ok) return res.status(502).json({ error: { code: "unreachable", message: "Could not fetch that page" } });
    const html = (await page.text()).slice(0, 200_000);
    const title = /<title>([^<]{0,200})<\/title>/i.exec(html)?.[1] ?? null;
    res.json({ url: target.href, title });
  });
}
