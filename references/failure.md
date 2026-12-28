# Failure

What plumb checks in how code reports, hides or recovers from errors.

## Swallowed errors

A `catch` that is empty, or only logs, on a path that changes state hides the failure from the caller and from monitoring. Yuan et al. studied 198 user-reported failures in Cassandra, HBase, HDFS, Hadoop MapReduce and Redis. They found "almost all (92%) of the catastrophic system failures are the result of incorrect handling of non-fatal errors explicitly signaled in software". "25% of the catastrophic failures were caused by ignoring explicit errors", and a handler that only logs counted as ignoring. In 35%, the handler was empty or only logged, aborted on an overly general exception, or held a TODO or FIXME.

In code: `try { await db.update(row) } catch (e) { console.error(e) }`, then execution carries on as if the write happened. Python: `except Exception: pass`.

Not a defect when: the operation is optional (a metric, a cache warm) and the code says so, or the handler rethrows or returns an error.

Verified: 2026-12-20 https://www.usenix.org/conference/osdi14/technical-sessions/presentation/yuan
Verified: 2026-12-20 https://www.eecg.toronto.edu/~yuan/papers/failure_analysis_osdi14.pdf

## Main path

Error handling is reviewed after the code works; a handler can also fail on every call because the main path is wrong. MITRE's CWE-684, "Incorrect Provision of Specified Functionality", covers code that "does not function according to its published specifications". MITRE marks it a class whose more specific children may fit better, so name the concrete fault in the finding: a query that the database rejects (an ambiguous or missing column, a type mismatch), a value of the wrong shape passed to a callee, a message built from the wrong field, a check that can never be true. Trace it from the entry point, and prefer a reproduction (`Proven`) when one is cheap.

In code: `SELECT org_id FROM sessions JOIN users ON users.id = sessions.user_id` when both tables have `org_id`; `send({ text: row.kind })` where the body should come from the payload.

Not a defect when: the path is unreachable in the deployed configuration and the code or docs say so.

Verified: 2026-12-20 https://cwe.mitre.org/data/definitions/684.html

## Success on failure

Catching an error and answering 2xx or `{ ok: true }` tells the client the work was done. RFC 9110 defines 2xx as "the client's request was successfully received, understood, and accepted". The client will not retry and the user will not be told, so the lost write stays lost. Yuan et al. show an HBase data loss caused by ignoring an exception. Answer with a status and body that say what failed.

In code: `catch (e) { log(e); return res.json({ ok: true }) }` or `return new Response("saved", { status: 200 })` inside the catch.

Not a defect when: the request is accepted for later processing and the reply says so (202 with a job id the client can check).

Verified: 2026-12-20 https://www.rfc-editor.org/rfc/rfc9110.html
Verified: 2026-12-20 https://www.eecg.toronto.edu/~yuan/papers/failure_analysis_osdi14.pdf

## Sentinel values

Returning a plausible default on failure is worse than an error when the default is then stored, charged or acted on. Examples are an exchange rate of 1, a price of 0 and an empty list. In Cloudflare's 18 November 2025 outage, the old FL proxy did not return errors. Instead, "bot scores were not generated correctly, resulting in all traffic receiving a bot score of zero". Customers with rules that block bots "would have seen large numbers of false positives". A value that looks valid travels further than an error.

In code: `const rate = await getRate().catch(() => 1); await charge(amount * rate)`, or `catch { return [] }` before a sync that deletes rows missing from the list.

Not a defect when: the default is truly neutral for every consumer and is never written or billed, such as an empty list rendered to the screen only.

Verified: 2026-12-20 https://blog.cloudflare.com/18-november-2025-outage/

## Partial failure

An operation with several steps that half-succeeds must say which steps happened. A batch endpoint must report each item. RFC 4918 defines 207 Multi-Status as providing "status for multiple independent operations". Zalando's guideline (rule 152) says "You MUST use code 207 for batch or bulk requests if the request can partially fail". Such a request "always responds with HTTP status code 207 unless a non-item-specific failure occurs".

In code: `for (const item of items) { try { await save(item) } catch {} } return res.status(200).json({ saved: true })`.

Not a defect when: the batch runs in one transaction, so all items commit or none do, and the status reflects that.

Verified: 2026-12-20 https://www.rfc-editor.org/rfc/rfc4918.html
Verified: 2026-12-20 https://opensource.zalando.com/restful-api-guidelines/

## Floating promises

A promise that is not awaited, returned or given a rejection handler loses its error and its ordering. typescript-eslint's `no-floating-promises` rule reports promise-valued statements not handled by `await`, `return`, `.then()` with two arguments, `.catch()` or `void`. It says floating promises cause "improperly sequenced operations, ignored Promise rejections, and more". Since Node v15.0.0 the default `--unhandled-rejections` mode is `throw`. With no `unhandledRejection` hook, a stray rejection is raised as an uncaught exception.

In code: `saveAudit(event);` in an async handler with no `await`, or `items.forEach(async i => await write(i))`.

Not a defect when: the call is deliberately detached with `void` or handed to `ctx.waitUntil()`, and it has its own `.catch()`.

Verified: 2026-12-20 https://typescript-eslint.io/rules/no-floating-promises/
Verified: 2026-12-20 https://nodejs.org/api/cli.html

## Config at boot

Read and validate required config once at startup, and stop if anything is missing. A fallback such as `?? "localhost"` or `|| "dev-secret"` lets a misconfigured deploy start and run against the wrong database or with a known key. The Twelve-Factor App calls config stored as constants in code "a violation of twelve-factor". Its test is whether the codebase "could be made open source at any moment, without compromising any credentials". OWASP's Secrets Management cheat sheet warns against secrets "hardcoded within the source code in plaintext".

In code: `const secret = process.env.JWT_SECRET || "changeme"` or `os.getenv("DATABASE_URL", "postgres://localhost/app")`.

Not a defect when: the default is a non-secret tuning value with a safe meaning in every environment, such as a page size or a log level.

Verified: 2026-12-20 https://12factor.net/config
Verified: 2026-12-20 https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html

## Logs

Logs must not hold secrets, tokens, passwords or request bodies that carry personal data. OWASP's Logging cheat sheet lists data that "should usually not be recorded directly in the logs". The list includes session identifiers, access tokens, authentication passwords and "Sensitive personal data". It asks for an "Interaction identifier" linking all events of one request. W3C Trace Context carries that id across services in the `traceparent` header, "understood by all vendors".

In code: `console.log("login", req.body)`, `logger.info({ headers: req.headers })`, or log lines with no request id.

Not a defect when: a logger redaction config strips the sensitive fields before output.

Verified: 2026-12-20 https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html
Verified: 2026-12-20 https://www.w3.org/TR/trace-context/

## Cached failures

Code often caches the connection promise at module scope so that every request shares one client. MongoDB's Node driver docs recommend this: "most applications only require a single instance of a MongoClient, even across multiple requests". But a settled promise is "locked-in". If the first connect rejects, every later request awaits the same rejected promise until the process restarts. Mongoose says that if the initial connection fails, the `mongoose.connect()` promise rejects and "Mongoose will not automatically try to reconnect".

In code: `let conn = mongoose.connect(uri); export const db = () => conn;` with no reset of `conn` on rejection.

Not a defect when: the cached promise is cleared on rejection (`conn = null` in a catch) so the next call retries.

Verified: 2026-12-20 https://www.mongodb.com/docs/drivers/node/current/connect/mongoclient/
Verified: 2026-12-20 https://mongoosejs.com/docs/connections.html
Verified: 2026-12-20 https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise

## Error reporting

Logs wait to be read; a reporter sends the error to someone. OWASP Top 10:2025 A09 (Security Logging & Alerting Failures) counts "Warnings and errors generate no, inadequate, or unclear log messages" and "Appropriate alerting thresholds and response escalation processes are not in place or effective" as failures. Next.js has `onRequestError` in `instrumentation.ts` "to track server errors to any custom observability provider". Error reports carry request data, so scrub it first; Sentry's `beforeSend` hooks "can be used to modify event data to remove sensitive information".

Node prints the stack and exits with code 1 on an uncaught exception by default, and warns: "It is not safe to resume normal operation after 'uncaughtException'." An unhandled rejection is raised as an uncaught exception. A handler that logs and carries on keeps a process alive in an unknown state; report, then exit and let the supervisor restart it.

In code: no reporter dependency, no `onRequestError`, no error middleware that forwards to one; `process.on("uncaughtException", (e) => console.error(e))` with no `process.exit`.

Not a defect when: the platform's log drain alerts on errors and the profile names it.

Verified: 2026-12-20 https://top10.owasp.org/2025/A09_2025-Security_Logging_and_Alerting_Failures/
Verified: 2026-12-20 https://nextjs.org/docs/app/api-reference/file-conventions/instrumentation
Verified: 2026-12-20 https://docs.sentry.io/platforms/javascript/guides/node/data-management/sensitive-data/
Verified: 2026-12-20 https://nodejs.org/api/process.html

## Shutdown

Kubernetes stops a container by "first sending a TERM (aka. SIGTERM) signal, with a grace period timeout, to the main process", then sends KILL. Docker and most hosts do the same. Node does nothing useful with it by default; `server.close()` "Stops the server from accepting new connections", and long jobs need their own stop. In Go, `ListenAndServe` returns as soon as `Shutdown` is called, so `main` has to wait for `Shutdown` itself to finish.

The signal can also be lost on the way. With the shell form of `ENTRYPOINT` or `CMD`, Docker says the program will not be "PID 1, and will not receive Unix signals". In one team's test, a rolling restart of a basic service dropped 14 requests, 2% of its traffic, and the same service with SIGTERM handling dropped none.

A drained server is still not a guarantee: a payment needs `effects.idempotent-retry` for the crash that no handler sees.

In code: `app.listen(PORT)` with no `SIGTERM` anywhere; `CMD npm start`; a queue worker that exits on the signal and leaves its job locked.

Not a defect when: the platform has no long-lived process, or the framework's server drains by default.

Verified: 2026-12-28 https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/
Verified: 2026-12-28 https://nodejs.org/api/http.html
Verified: 2026-12-28 https://pkg.go.dev/net/http
Verified: 2026-12-28 https://docs.docker.com/reference/dockerfile/
Verified: 2026-12-28 https://dev.to/criteo_tech_community/importance-of-graceful-shutdown-in-kubernetes-2ikb

## Log growth

Docker's default `json-file` driver keeps everything: "By default, no log-rotation is performed", which "can lead to disk space exhaustion". `max-size` "Defaults to -1 (unlimited)". Docker recommends the `local` driver, which rotates, and keeps the old default for compatibility. A daemon-wide setting in `/etc/docker/daemon.json` also works and is not visible in the repo. A log or audit table grows the same way without a retention job.

In code: `fs.createWriteStream('app.log', { flags: 'a' })`, `logging.FileHandler('app.log')`, a Compose file with `restart: always` and no `logging:` options.

Not a defect when: `RotatingFileHandler`, a logger with `maxsize` and `maxFiles`, a `logrotate` entry, or a host that takes stdout.

Verified: 2026-12-28 https://docs.docker.com/engine/logging/configure/
Verified: 2026-12-28 https://docs.docker.com/engine/logging/drivers/json-file/
