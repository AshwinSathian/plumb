import { db } from "../db/index.js";

export default function mount(router) {
  router.get("/health", async (_req, res) => {
    db.prepare("SELECT 1").get();
    res.json({ status: "up" });
  });
}
