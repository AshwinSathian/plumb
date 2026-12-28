import { createServer } from "node:http";
import { Router, decorate } from "./router.js";
import { log } from "./lib/log.js";
import accounts from "./routes/accounts.js";
import transfers from "./routes/transfers.js";
import invoices from "./routes/invoices.js";
import webhooks from "./routes/webhooks.js";
import session from "./routes/session.js";
import passwordReset from "./routes/password-reset.js";
import uploads from "./routes/uploads.js";
import previews from "./routes/previews.js";
import admin from "./routes/admin.js";
import health from "./routes/health.js";
import { startOutbox } from "./jobs/outbox.js";

const router = new Router();
for (const mount of [accounts, transfers, invoices, webhooks, session, passwordReset, uploads, previews, admin, health]) mount(router);

const server = createServer(async (req, res) => {
  decorate(res);
  try {
    await router.handle(req, res);
  } catch (err) {
    log.error("unhandled", { method: req.method, path: req.url, message: err.message });
    if (!res.headersSent) res.status(500).json({ error: { code: "internal", message: "Something went wrong on our side" } });
  }
});

// A crash leaves the process in an unknown state: log it and exit, and let the supervisor restart it.
process.on("uncaughtException", (err) => {
  log.error("uncaught", { message: err.message });
  process.exit(1);
});

server.headersTimeout = 10_000;
server.requestTimeout = 30_000;
server.listen(Number(process.env.PORT || 8080), "127.0.0.1", () => log.info("listening", { port: server.address().port }));
startOutbox();

// A deploy sends SIGTERM: take no new connections, let running requests finish, then exit.
process.on("SIGTERM", () => {
  log.info("stopping");
  setTimeout(() => process.exit(1), 25_000).unref();
  server.close(() => process.exit(0));
});
