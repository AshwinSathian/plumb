# Effects

What plumb checks in code that calls other systems, writes data or does work that must happen once.

## Timeouts

Every outbound call needs an explicit timeout: HTTP, database, queue and LLM calls alike. Amazon's stated best practice is "to set a timeout on any remote call, and generally on any call across processes even on the same box", with both a connection timeout and a request timeout. A call without one can hang as long as the other side does. In browsers and Node, the documented way to bound a `fetch()` is to pass a signal from `AbortSignal.timeout(ms)`. That signal aborts with a `TimeoutError` DOMException.

In code: `await fetch(url)` or `db.query(sql)` with no `signal`, `timeout` or deadline option anywhere in the call chain.

Not a defect when: a shared client, wrapper or driver config sets the timeout for every call it makes.

Verified: 2026-12-20 https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/
Verified: 2026-12-20 https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout_static

## Retries

Retries must be bounded, use exponential backoff and add jitter. Google's SRE book says "Always use randomized exponential backoff when scheduling retries" and "Limit retries per request". Brooker's AWS post finds that un-jittered exponential backoff "is the clear loser". Retry only what can succeed later. AWS says client errors "should not be retried with the same request", and APIs with side effects "aren't safe to retry unless they provide idempotency". Retry at one layer only, because "the retries at each layer multiply -- first three tries, then nine tries".

Retries are not only loops. In a study of 70 retry incidents across 8 open-source systems, a missing cap on attempts (13 issues) and a missing delay (10) were the commonest policy faults, and "25% of issues deal with asynchronous task re-enqueueing": a job that puts itself back on the queue with no attempt count retries forever.

In code: `while (true) { try { return await call() } catch {} }`, a fixed `sleep(1000)` between attempts, retrying a 400, a consumer that re-enqueues its message on failure with no attempt count, or retries in both the SDK and the caller.

Not a defect when: the operation is idempotent and the loop has a cap, backoff and jitter, and no other layer also retries.

Verified: 2026-12-20 https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/
Verified: 2026-12-20 https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/
Verified: 2026-12-20 https://sre.google/sre-book/addressing-cascading-failures/
Verified: 2026-12-20 https://doi.org/10.1145/3694715.3695971

## Idempotency

A side effect that can be retried needs an idempotency key or a natural key: charges, sends, order creation. Store the key in the same transaction as the effect. Scope it to the caller. Brandur Leach's Postgres design puts a unique index on `(user_id, idempotency_key)`. Bind the key to the request. Stripe "compares incoming parameters to those of the original request and errors if they're not the same", and Leach answers a mismatch with 409. The IETF Idempotency-Key header is still `draft-ietf-httpapi-idempotency-key-header-09`, an Active Internet-Draft, not an RFC. Its section 2.4 lets a resource store a fingerprint of the payload with the key.

In code: `POST /orders` inserts a row and calls `stripe.charges.create()` with no key, or it looks up a key without checking the caller or the parameters.

Not a defect when: a unique constraint on a natural key, such as an order number, makes the second write fail.

Verified: 2026-12-20 https://docs.stripe.com/api/idempotent_requests
Verified: 2026-12-20 https://brandur.org/idempotency-keys
Verified: 2026-12-20 https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/

## Dual writes

Committing to the database and then publishing, enqueuing or emailing is two writes with no shared transaction. If the process dies between them, the second effect is lost. If the second effect is retried, it can happen twice. The transactional outbox writes the message to an outbox table in the same transaction. A relay sends it later, so "messages are guaranteed to be sent if and only if the database transaction commits". The relay "might publish a message more than once", so consumers must still be idempotent. A reconciler that re-publishes from stored state also works.

In code: `await db.commit(); await queue.send(evt);` or `await sendEmail()` right after the insert, with nothing recording that the send is still owed.

Not a defect when: the second effect is rebuilt from committed state by a relay, outbox or reconciliation job.

Verified: 2026-12-20 https://microservices.io/patterns/data/transactional-outbox.html

## Consumers

Queues and webhooks deliver at least once, so the consumer must tolerate duplicates. Cloudflare Queues messages "may be delivered more than once". Cloudflare suggests a unique ID generated at write time, used as the primary key downstream. Amazon SQS standard queues can return a message again, and AWS says to "Design your applications to be idempotent". Dedupe by message or event id, or make the handler idempotent by nature.

In code: `queue(batch) { for (const m of batch.messages) await credit(m.body.userId, m.body.amount) }` with no record of processed ids.

Not a defect when: the handler is an upsert or set operation whose repeat leaves the same state.

Verified: 2026-12-20 https://developers.cloudflare.com/queues/reference/delivery-guarantees/
Verified: 2026-12-20 https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/standard-queues-at-least-once-delivery.html
Verified: 2026-12-20 https://microservices.io/patterns/data/transactional-outbox.html

## Job watermarks

A scheduled job that records "processed up to now" when it finishes skips rows changed while it ran. Take the upper bound when the run starts, query up to it and save that value. The Kafka Connect JDBC source connector works this way. Each run "retrieves data from the last time you fetched until the current time minus the delay". The delay exists "to allow transactions with an earlier timestamp to complete".

In code: `rows = select where updated_at > last; process(rows); last = new Date()` (Python: `last = datetime.now()` after the loop).

Not a defect when: the saved watermark is the largest `updated_at` actually read, or the job uses a change feed with its own cursor.

Verified: 2026-12-20 https://docs.confluent.io/kafka-connectors/jdbc/current/source-connector/source_config_options.html

## Fan-out

`Promise.all` over a caller-sized array, or one goroutine per item, starts unbounded concurrent work. A large input then exhausts connections, memory or a downstream rate limit. AWS designs services "to perform bounded work" and pages any API that can return a list. It notes that systems "become slower as they are given more concurrent work". Cap the input size, the concurrency or both.

In code: `await Promise.all(req.body.ids.map(id => fetchUser(id)))`. In Go: `for _, id := range ids { go fetch(id) }`.

Not a defect when: the input length is validated against a small maximum, or a pool or semaphore limits the concurrency.

Verified: 2026-12-20 https://aws.amazon.com/builders-library/using-load-shedding-to-avoid-overload/

## Caching

An in-process map keyed by input grows with every distinct input unless something bounds it. AWS names "cache size, expiration policy, and eviction policy" as some of the hardest choices. It says TTL expiry and LRU eviction are the most common policies. Errors can be cached on purpose as a "negative cache" with "a different TTL than positive cache entries", as long as the error still reaches the client. The defect is storing a failure as if it were a good value. AWS also warns that a poisoned entry reaches every request "made while this value remains in the cache".

In code: `const cache = new Map(); cache.set(req.query.q, result)` with no size limit or TTL, or `catch { cache.set(key, []) }`.

Not a defect when: the key space is small and fixed (enum values, config), or errors go into a separate cache with a short TTL.

Verified: 2026-12-20 https://aws.amazon.com/builders-library/caching-challenges-and-strategies/

## Workers

On Cloudflare Workers, work that runs after the response must go through `ctx.waitUntil()`. A promise that is neither awaited nor passed to `waitUntil` "can be canceled when the invocation ends". `waitUntil` has a 30-second limit after the response is sent or the client disconnects. That limit is shared by all `waitUntil` calls in the request. Longer work belongs on a Queue. Isolates are reused, so "a variable set during one request is still present during the next". That causes cross-request leaks.

In code: `env.DB.prepare(sql).run(); return new Response("ok")` with no `await` or `ctx.waitUntil`, or `let currentUser` at module scope set inside `fetch`.

Not a defect when: module-scope values are immutable or request-independent (constants, compiled regexes, clients that hold no request data).

Verified: 2026-12-20 https://developers.cloudflare.com/workers/runtime-apis/context/
Verified: 2026-12-20 https://developers.cloudflare.com/workers/best-practices/workers-best-practices/

## Durable Objects

Each Durable Object keeps its storage until code clears it, and Cloudflare says to call `deleteAll()` for that. Deleting individual keys "is not sufficient". So one object per caller-chosen name, with no cleanup path, accumulates storage. Input gates block new events only during synchronous execution. Awaiting `fetch()` "opens the input gate, allowing other requests to interleave", so state read before an `await` can be stale after it. Alarms have "guaranteed at-least-once execution" and are retried with exponential backoff "starting at a 2 second delay" for "up to 6 retries", so `alarm()` must be idempotent.

In code: `env.ROOM.idFromName(req.query.room)` for any string, with no `deleteAll()`; `const n = this.count; await fetch(x); this.count = n + 1`; an `alarm()` that charges without checking state.

Not a defect when: names come from a bounded set, or an alarm or job deletes idle objects.

Verified: 2026-12-20 https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/
Verified: 2026-12-20 https://developers.cloudflare.com/durable-objects/api/alarms/

## Slow work in the request

Work the caller does not need back should run after the response. Next.js's `after` is "useful for tasks and other side effects that should not block the response", but its guide says the callback "is not retried or saved anywhere", so work that must happen belongs in a queue or a job table. Platforms cut long requests off: Vercel returns "a 504 error code (FUNCTION_INVOCATION_TIMEOUT)" past the function's max duration, Cloudflare's `waitUntil()` "can extend execution for up to 30 seconds after the response is sent". Webhook senders are stricter. Stripe: "must quickly return a successful status code (2xx) before any complex logic that could cause a timeout", and handle events "with an asynchronous queue". GitHub wants a 2xx "within 10 seconds", Shopify allows "a five-second timeout for the entire request", Slack "within three seconds". A slow handler is retried, so the work runs again.

In code: `await sendWelcomeEmail(user)` before `return Response.json(...)` in a signup route; `await openai.chat.completions.create(...)` or `await resend.emails.send(...)` inside a webhook handler before it answers.

Not a defect when: the response needs the result (a summary route returns the model's answer); the work is fast and local.

Verified: 2026-12-20 https://nextjs.org/docs/app/api-reference/functions/after
Verified: 2026-12-20 https://nextjs.org/docs/app/guides/background-jobs
Verified: 2026-12-20 https://vercel.com/docs/functions/limitations
Verified: 2026-12-20 https://developers.cloudflare.com/workers/platform/limits/
Verified: 2026-12-20 https://docs.stripe.com/webhooks
Verified: 2026-12-20 https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks
Verified: 2026-12-20 https://shopify.dev/docs/apps/build/webhooks/subscribe/https

## Blocking the event loop

FastAPI runs an ordinary `def` route "in an external threadpool that is then awaited, instead of being called directly (as it would block the server)". An `async def` route gets no such help: it runs on the event loop, so a blocking call inside it stops everything else in that worker. A helper called from the route is called directly too, whichever way the route is declared.

In code: `async def quote(): return requests.get(URL, timeout=5).json()`, `time.sleep(2)` in an async route, a sync SQLAlchemy session used in `async def`.

Not a defect when: the route is a plain `def`, or the call goes through `asyncio.to_thread` or `run_in_threadpool`.

Verified: 2026-12-28 https://fastapi.tiangolo.com/async/

## Sending domain

Google: "we recommend that you always set up SPF, DKIM, and DMARC for your domains", and mail without them "might be marked as spam or rejected with a 5.7.26 error". All senders to Gmail need SPF or DKIM; bulk senders need all three. The From domain must align with the SPF or DKIM domain for DMARC to pass. A DMARC policy of `none` only reports, so move to `quarantine` or `reject` once the reports show your own mail passing.

In code: nothing. `dig +short TXT _dmarc.example.com` and the provider's domain page show the state.

Not a defect when: the app sends no email.

Verified: 2026-12-28 https://support.google.com/mail/answer/81126
