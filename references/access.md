# Access

Who may touch which object, function, tenant and credential in a backend or API, and what the code looks like when that check is missing.

## Object scope

API1:2023 Broken Object Level Authorization covers this. An API that loads a record by a client-supplied ID must check that the logged-in user may act on that record. The check belongs in every function that uses client input to reach a record. OWASP says that comparing the session's user ID with the ID parameter is not enough on its own, because it covers only a small subset of cases. The Multi-Tenant cheat sheet says to enforce ownership "at a boundary traversed by every tenant-owned access path", and it names row-level security as one way to do it.

In code: `const doc = await db.doc.findUnique({ where: { id: req.params.id } })` with no owner or tenant condition and no policy check afterwards.

Not a defect when: the scope is enforced on every path to that table, for example by a Postgres RLS policy under a non-bypass role, a repository base class that adds the owner filter, or middleware that runs on every such route.

Verified: 2026-12-20 https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/
Verified: 2026-12-20 https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html

## Function guards

API5:2023 Broken Function Level Authorization covers this. OWASP says enforcement "should deny all access by default, requiring explicit grants to specific roles for access to every function". Administrative functions are the main target. Do not judge whether a route is admin-only from its URL path, because admin endpoints often sit next to regular ones under paths like `/api/users`. A user who switches the HTTP method, for example from GET to DELETE, should not reach an action they lack rights to. The Authorization cheat sheet lists "Deny by Default" and "Validate the Permissions on Every Request".

In code: `router.post('/api/invites/new', createInvite)` in a router whose admin routes elsewhere carry `requireRole('admin')`.

Not a defect when: a router-level or framework-level guard that covers the route is applied before the handler runs, or the route is meant to be public and is documented as public.

Verified: 2026-12-20 https://owasp.org/API-Security/editions/2023/en/0xa5-broken-function-level-authorization/
Verified: 2026-12-20 https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html

## Sibling guards

A common shape of API5:2023 is one route that lacks the guard its siblings carry. The route is usually added later and misses the shared wrapper. OWASP asks for "a consistent and easy-to-analyze authorization module that is invoked from all your business functions". It warns that admin endpoints often live under the same paths as regular ones. It also says administrative functions inside a regular controller need their own role checks. This tool detects the shape by comparing guard identifiers across a route group.

In code: in `users.ts`, `GET /users/:id`, `PATCH /users/:id` and `DELETE /users/:id` all pass through `requireAuth`, while `POST /users/:id/export` was added later without it.

Not a defect when: the odd route is public by design, such as login or a health check, or a guard applied at the mount point covers it.

Verified: 2026-12-20 https://owasp.org/API-Security/editions/2023/en/0xa5-broken-function-level-authorization/

## Tenancy

Tenant context should come from server-verified identity. The OWASP Multi-Tenant cheat sheet says to treat client-supplied tenant identifiers "as selectors only" and to verify that the authenticated principal belongs to the selected tenant. A header such as `X-Tenant-ID` is untrusted input. The tenant must be part of every cache key whose value varies by tenant. Queue messages must carry tenant context from the authenticated producer, and consumers must re-check it. Storage should be partitioned per tenant, with an exact prefix boundary such as `tenants/acme/` and not `tenants/acme`. The cheat sheet lists privilege escalation across tenants through admin functions as a threat.

In code: `const tenantId = req.headers['x-tenant-id']; cache.get("user:" + userId)`. The tenant is taken from the request with no membership check, and the cache key leaves out the tenant.

Not a defect when: the request's tenant selector is checked against the caller's verified memberships before use, or the cached value really is global.

Verified: 2026-12-20 https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html
Verified: 2026-12-20 https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/

## Webhooks

Recompute the signature over the raw request body before parsing it. Stripe and Standard Webhooks both warn that parsing and re-serializing JSON breaks verification. Compare signatures in constant time. GitHub says: "Never use a plain == operator", and it suggests `crypto.timingSafeEqual`. Reject deliveries whose signed timestamp falls outside a tolerance. Stripe's libraries default to 5 minutes and Stripe warns against a tolerance of 0. Store event IDs and skip repeats, because a valid signature alone does not stop a replay. GitHub signs the body only, so for GitHub there is no authenticated timestamp to check.

In code: `app.use(express.json())` runs before the webhook route, then `if (sig === hmac(JSON.stringify(req.body)))`.

Not a defect when: the provider's official verification library is called with the raw body, for example `stripe.webhooks.constructEvent(rawBody, sig, secret)`.

Verified: 2026-12-20 https://raw.githubusercontent.com/standard-webhooks/standard-webhooks/main/spec/standard-webhooks.md
Verified: 2026-12-20 https://docs.stripe.com/webhooks
Verified: 2026-12-20 https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries
Verified: 2026-12-20 https://cheatsheetseries.owasp.org/cheatsheets/Webhook_Security_Cheat_Sheet.html

## SSRF

API7:2023 Server Side Request Forgery covers this. OWASP advises allow lists of URL schemes and ports where possible, and says to disable HTTP redirections. Where any external host must be reachable, the SSRF Prevention cheat sheet says to resolve all A and AAAA records. Reject loopback, link-local, private, multicast and other special-purpose addresses. Then connect only to the validated IP, because a second DNS lookup allows DNS rebinding. Cloud metadata lives at 169.254.169.254, inside link-local 169.254.0.0/16. Allow only the HTTP or HTTPS protocol.

In code: `await fetch(req.body.url)`, or `axios.get(userUrl)` with redirects left on.

Not a defect when: the host is matched exactly against a fixed allow list and the request is built from the allow-list entry, or the fetch goes through an egress proxy that enforces these rules.

Verified: 2026-12-20 https://owasp.org/API-Security/editions/2023/en/0xa7-server-side-request-forgery/
Verified: 2026-12-20 https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html

## JWT

RFC 8725 §2.1 describes attackers who switch `alg` to "none" or from RS256 to HS256. Under §3.1, libraries must let the caller fix the allowed algorithms and must use no others. Under §3.2, libraries SHOULD NOT accept "none" unless the caller asks for it. Under §3.8, the keys must belong to the `iss` issuer. Under §3.9, `aud` must be validated when an issuer serves several audiences. §3.10 warns that `kid`, `jku` and `x5u` are untrusted input. In jsonwebtoken, `jwt.decode` "will not verify whether the signature is valid". `jwt.verify` checks `exp` unless `ignoreExpiration` is set. It checks `aud` and `iss` only when the `audience` and `issuer` options are given.

In code: `const user = jwt.decode(token)` used for authorization, or `jwt.verify(token, key)` with no `algorithms`, `audience` or `issuer` options.

Not a defect when: `decode` is used only to read `kid` before a `verify` call that pins `algorithms`.

Verified: 2026-12-20 https://www.rfc-editor.org/rfc/rfc8725.txt
Verified: 2026-12-20 https://raw.githubusercontent.com/auth0/node-jsonwebtoken/master/README.md

## Token storage

If an attacker can read the store, plaintext tokens can be reused. The OWASP Session Management cheat sheet says to store a one-way verifier when read-only disclosure of the store is in scope, and that a fast hash such as SHA-256 is enough for high-entropy random tokens. The Multi-Tenant cheat sheet says to return a tenant API credential once and store only its hash. The Forgot Password cheat sheet requires reset tokens to be stored securely, used once and given an expiry. RFC 9700 §4.14 describes refresh token rotation. Each refresh issues a new token and invalidates the old one. If an invalidated token is presented, the server revokes the active token. Public clients must use either rotation or sender-constrained tokens (§2.2.2).

In code: `await db.apiKey.create({ data: { key: rawKey } })`, or a refresh handler that issues a new token and leaves the old one valid.

Not a defect when: the stored value is a hash or a ciphertext and the plaintext is shown to the user only once.

Verified: 2026-12-20 https://www.rfc-editor.org/rfc/rfc9700.txt
Verified: 2026-12-20 https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
Verified: 2026-12-20 https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html
Verified: 2026-12-20 https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html

## Password hashing

The OWASP Password Storage cheat sheet currently says:

- Argon2id: at least 19 MiB of memory, an iteration count of 2 and 1 degree of parallelism.
- scrypt, if Argon2id is not available: a CPU/memory cost of at least 2^17, a block size of 8 (1024 bytes) and a parallelization parameter of 1.
- bcrypt, for legacy systems: a work factor of 10 or more and a password limit of 72 bytes.
- PBKDF2, when FIPS-140 compliance is required: 600,000 iterations with HMAC-SHA-256. The page also lists 220,000 iterations for HMAC-SHA512.

These parameters make each guess slow for an attacker who steals the hashes.

In code: `crypto.createHash('sha256').update(pw)`, `bcrypt.hash(pw, 8)`, or `pbkdf2Sync(pw, salt, 10000, 32, 'sha256')`.

Not a defect when: the parameters meet these minimums, or an identity provider stores the passwords.

Verified: 2026-12-20 https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html

## Rate limits

API4:2023 says to limit how often one client or user can run a single operation, for example validating an OTP or requesting password recovery. It also says to set spending limits on providers such as SMS. API6:2023 covers flows that hurt the business when automated. It lists defences such as device fingerprinting, human detection and non-human pattern analysis. The Authentication cheat sheet ties failed-login counters to the account, not the source IP. It also warns that a lockout can be abused to deny service to other users. Under MDN's guidance, security uses of `X-Forwarded-For` must take only the addresses added by trusted proxies, counted from the rightmost entry. In Express, setting `trust proxy` to `true` takes the leftmost entry, which a client can set.

In code: `app.post('/login', login)` with no limiter, or `app.set('trust proxy', true)` used to key a limiter.

Not a defect when: the limit is enforced upstream, at a gateway or WAF, for that route.

Verified: 2026-12-20 https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/
Verified: 2026-12-20 https://owasp.org/API-Security/editions/2023/en/0xa6-unrestricted-access-to-sensitive-business-flows/
Verified: 2026-12-20 https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
Verified: 2026-12-20 https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/X-Forwarded-For
Verified: 2026-12-20 https://expressjs.com/en/guide/behind-proxies.html

## Limiter state

API4:2023 counts a missing or badly set "maximum allocable memory" as a vulnerability. A rate limiter or counter keyed by a value the caller picks, such as a username, email or IP, creates one entry per distinct value. If entries never expire and the map has no cap, an attacker who sends fresh keys grows memory or storage without bound. That exhausts the resource the limiter was meant to protect. Each entry needs a TTL, or the structure needs a size cap with eviction.

In code: `const hits = new Map(); hits.set(req.body.email, (hits.get(req.body.email) ?? 0) + 1)` with no deletion or sweep.

Not a defect when: the store expires keys, for example Redis `INCR` with `EXPIRE`, or an LRU with a maximum size.

Verified: 2026-12-20 https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/

## Uploads

The OWASP File Upload cheat sheet says to set a file size limit and to give each file a name the application generates, such as a UUID. It also says not to trust the client's Content-Type, because it "can be spoofed", and to check the file signature as well. API4:2023 says to enforce a maximum upload size wherever the file is stored. In multer, every `limits` field, including `fileSize` and `files`, defaults to `Infinity`. The README warns that memory storage "can cause your application to run out of memory" with very large files or many small ones.

In code: `multer({ storage: multer.memoryStorage() })` with no `limits`, then `fs.writeFile(path.join(dir, file.originalname), file.buffer)`.

Not a defect when: `limits.fileSize` and `limits.files` are set, or a proxy caps the body size upstream and files are streamed to disk or object storage.

Verified: 2026-12-20 https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html
Verified: 2026-12-20 https://raw.githubusercontent.com/expressjs/multer/main/README.md
Verified: 2026-12-20 https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/

## Secrets

The OWASP Secrets Management cheat sheet advises secrets detection before commit, in the IDE or a pre-commit hook. It says secrets must never be logged in plaintext, and it calls for masking or encryption. Exposed keys "should undergo immediate revocation". Gitleaks scans git history through `git log -p`. Its `--redact` flag hides all of a secret in output by default, or a chosen percentage. When this tool reports a secret, it shows the type, the file and line, and only the last four characters.

In code: `const STRIPE_KEY = 'sk_live_...'` in source, or a `.env` file committed in an earlier commit.

Not a defect when: the value is a documented test fixture or placeholder, or it is read from the environment or a secrets manager at runtime.

Verified: 2026-12-20 https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html
Verified: 2026-12-20 https://raw.githubusercontent.com/gitleaks/gitleaks/master/README.md

## NoSQL operators

When request data reaches a MongoDB filter as an object, an attacker can send `{"password": {"$ne": null}}` in place of a string. The WSTG says Express's `extended` query parser and `express.urlencoded({ extended: true })` turn `param[$ne]=x` into the same object. Both were the default before Express 5. The WSTG fix is to check the type of every value and reject objects or arrays where a scalar is expected. It also suggests stripping `$` keys, for example with Mongoose's `sanitizeFilter`. That option is false by default. When on, it wraps nested `$` objects in `$eq`.

In code: `User.findOne({ email: req.body.email, password: req.body.password })`.

Not a defect when: a schema validator such as zod or Joi has already forced the field to a string, or the value is cast with `String(...)`.

Verified: 2026-12-20 https://raw.githubusercontent.com/OWASP/wstg/master/document/11-Injection/02-NoSQL_Injection.md
Verified: 2026-12-20 https://mongoosejs.com/docs/api/mongoose.html

## Cookie sessions

The OWASP Session Management cheat sheet treats `Secure` and `HttpOnly` as mandatory for session cookies. Session cookies must set `SameSite=Strict` (preferred) or `Lax` explicitly. SameSite is defence in depth, "not a replacement for a CSRF token". The `__Host-` prefix needs `Secure`, `Path=/` and no `Domain`, and the cheat sheet recommends it for session IDs. The CSRF cheat sheet says to use the framework's built-in CSRF protection. Without one, add CSRF tokens to all state-changing requests and validate them on the backend. Fetch Metadata headers are an option for modern-browser-only software.

In code: `res.cookie('sid', id)` with no options, or `session({ cookie: { secure: false } })` on a POST route with no CSRF check.

Not a defect when: auth uses a bearer header and not cookies, or a CSRF middleware or Fetch Metadata check covers the route.

Verified: 2026-12-20 https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
Verified: 2026-12-20 https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html

## Row-level security

Supabase serves tables in exposed schemas over a REST API that the browser calls with the publishable key. Its docs: "A table in an exposed schema without RLS is readable and writable by any role with a grant on it. Enable RLS on every table in an exposed schema." Once RLS is on, "no data is accessible through the API when using a publishable key, until you create policies". A policy of `using (true)` on a write lets anyone write; Supabase's own linter (splinter lint 0024) flags write policies that are always true and leaves `select ... using (true)` alone as deliberate public read. The exposure is real: the reporter of CVE-2025-48757 found 303 exposed endpoints across 170 of 1,645 apps built with one AI app builder.

In code: `create table public.notes (...)` in `supabase/migrations/` with no `alter table public.notes enable row level security`; `create policy "anyone" on orders for update using (true)`.

Not a defect when: the table is in a schema the API does not expose, or the migration revokes the API roles' grants on it. Tables created in the dashboard are invisible to the repo: say so in `assumptions`.

Verified: 2026-12-20 https://supabase.com/docs/guides/database/postgres/row-level-security
Verified: 2026-12-20 https://github.com/supabase/splinter
Verified: 2026-12-20 https://mattpalmer.io/posts/statement-on-CVE-2025-48757/

## Browser-exposed keys

Frameworks copy variables with a public prefix into the JavaScript they send to the browser. Next.js: a `NEXT_PUBLIC_` variable "will be inlined into any JavaScript sent to the browser". Vite: "Variables prefixed with VITE_ will be exposed in client-side source code after Vite bundling" and "VITE_* variables should not contain sensitive information such as API keys." Supabase: "A secret key bypasses every Row Level Security policy you have. Never put one in a browser, a shipped application, or source control." Escape's scan of apps built with AI app builders found "Tokens such as Supabase service keys were often trivially retrievable from frontend bundles".

In code: `NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY`, `VITE_OPENAI_API_KEY`, `EXPO_PUBLIC_STRIPE_SECRET_KEY`, `NEXT_PUBLIC_DATABASE_URL`.

Not a defect when: the key is made to be public: Supabase publishable (`sb_publishable_`) and legacy anon keys, Stripe publishable keys (`pk_`), Firebase web config.

Verified: 2026-12-20 https://nextjs.org/docs/app/guides/environment-variables
Verified: 2026-12-20 https://vite.dev/guide/env-and-mode
Verified: 2026-12-20 https://supabase.com/docs/guides/getting-started/api-keys
Verified: 2026-12-20 https://escape.tech/blog/methodology-how-we-discovered-vulnerabilities-apps-built-with-vibe-coding/

## Paid calls

A route that calls a model API spends money on every request. OWASP LLM10:2025 (Unbounded Consumption) calls the attack Denial of Wallet and says to "Apply rate limiting and user quotas to restrict the number of requests a single source entity can make in a given time period" and to "ensure that inputs do not exceed reasonable size limits". Output is capped by the request itself: Anthropic's Messages API requires `max_tokens`; OpenAI's Responses API takes an optional `max_output_tokens` (null when unset), so a call without it can run to the model's limit. An agent loop that calls tools needs a step cap (`maxSteps`, `stopWhen`, a counter) or it can loop until the provider stops it. OpenAI's rate-limit guide suggests you "set a usage limit for individual users within a specified time frame".

In code: `export async function POST(req) { const { prompt } = await req.json(); return openai.chat.completions.create({ model, messages: [{ role: "user", content: prompt }] }) }` with no caller check, no quota, no length check.

Not a defect when: a gateway in front enforces per-caller budgets and the profile names it; the route is internal and only called by a job with its own budget.

Verified: 2026-12-20 https://genai.owasp.org/llmrisk/llm102025-unbounded-consumption/
Verified: 2026-12-20 https://platform.claude.com/docs/en/api/messages
Verified: 2026-12-20 https://developers.openai.com/api/docs/guides/rate-limits
Verified: 2026-12-20 https://developers.openai.com/api/reference/resources/responses/methods/create

## Prices

The server decides what a purchase costs and whether it was paid. OWASP API6:2023 (Unrestricted Access to Sensitive Business Flows) covers flows such as buying that are safe one call at a time but abused when automated; a price taken from the request is the cheapest form of that abuse. The reporter of CVE-2025-48757 describes a crafted request that inserted a paid record directly, "thereby bypassing the Stripe integration". With Stripe Checkout, send a server-side Price id (`price: PRICES[plan]`), not `price_data.unit_amount` from the body; read the paid status from the webhook or the Checkout Session, not from the client.

In code: `unit_amount: body.amount`, `amount: req.body.total`, `status: body.status` written to an orders table, `isPaid: input.paid`.

Not a defect when: the payer chooses the amount by design (a donation, a tip) and the server bounds it.

Verified: 2026-12-20 https://owasp.org/API-Security/editions/2023/en/0xa6-unrestricted-access-to-sensitive-business-flows/
Verified: 2026-12-20 https://mattpalmer.io/posts/statement-on-CVE-2025-48757/
Verified: 2026-12-20 https://docs.stripe.com/checkout/fulfillment

## Fulfilment

Stripe: "You can't rely on triggering fulfilment only from your checkout landing page, because it's not guaranteed customers visit that page." Webhooks are required. The fulfilment function "might be called multiple times, possibly concurrently, for the same Checkout Session", so it must check `payment_status` and record that fulfilment happened. Stripe still recommends also fulfilling from the landing page, through the same function, because "webhooks can sometimes be delayed". Stripe retries an unacknowledged event "for up to three days with an exponential backoff in live mode", and "doesn't guarantee the delivery of events in the order that they're generated", so the handler must cope with both. Renewals, failed payments and cancellations arrive only as webhooks.

In code: a `/checkout/success` route that calls `stripe.checkout.sessions.retrieve(id)` and sets `plan = 'pro'`, with no webhook handler for `checkout.session.completed` anywhere in the repo.

Not a defect when: the landing page and the webhook both call one idempotent fulfilment function.

Verified: 2026-12-20 https://docs.stripe.com/checkout/fulfillment
Verified: 2026-12-20 https://docs.stripe.com/webhooks

## Ending sessions

OWASP's Session Management cheat sheet: when a session ends the application "must take active actions to invalidate the session on both sides, client and server. The latter is the most relevant and mandatory from a security perspective." Clearing the cookie only asks one browser to forget it. A signed token with no server record cannot be ended, so it needs a short life plus a refresh token that can be revoked, or a version number on the user that the check compares.

In code: a logout handler that only calls `res.clearCookie('sid')`; a 30-day JWT with no revocation; a password change that leaves other sessions alive.

Not a defect when: the auth provider's own sign-out call revokes the session (`supabase.auth.signOut()`, `auth.api.signOut`).

Verified: 2026-12-28 https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html

## Recovery tokens

OWASP's Forgot Password cheat sheet asks for tokens that are "Single use and expire after an appropriate period", and says "After successful recovery, invalidate existing sessions and outstanding password reset and recovery links or codes so they cannot restore an attacker's access." Delete the token in the statement that reads it (`DELETE ... RETURNING`) so that two requests cannot both use it. A signed token with only an expiry can be replayed until it runs out; tie it to the current password hash, or store it.

In code: a handler that verifies a reset JWT and sets the password; `SELECT ... FROM reset_tokens WHERE token = ?` with no delete, no `used_at` and no expiry test.

Not a defect when: the auth provider issues and consumes the token.

Verified: 2026-12-28 https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html

## Account enumeration

OWASP's Authentication cheat sheet: an application "must respond with a generic error message" whichever part of the login was wrong, so that no "discrepancy factor" shows which accounts exist. Status codes and timing leak it too: a login that skips the password hash when the user is missing answers sooner. The Forgot Password sheet asks to "Return a consistent message for both existent and non-existent accounts" in "a consistent amount of time". The cheat sheet also says this costs usability and that rate limits or a CAPTCHA can stand in where a clear message has to stay.

In code: `if (!user) return res.status(404).json({ error: 'No user with that email' })` in a login handler; a hash compare that runs only when the user exists.

Not a defect when: both cases run a hash compare and share one answer.

Verified: 2026-12-28 https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
Verified: 2026-12-28 https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html

## File storage

Supabase: "When a bucket is set to Public, anyone with a file's public URL can download it. Storage skips access controls when it serves a file from a public bucket." Its private buckets hand out a signed URL that "gives access until it expires". A broad `SELECT` policy on a public bucket also "lets clients list every object in it". On S3, new buckets are private by default, "However, users can modify bucket policies, access point policies, or object permissions to allow public access"; Block Public Access overrides those.

In code: `createBucket('documents', { public: true })`, `insert into storage.buckets (id, name, public) values ('invoices', 'invoices', true)`, `ACL: 'public-read'`, `block_public_policy = false`.

Not a defect when: the bucket holds only files meant for everyone. Buckets made in a dashboard are invisible to the repo: say so in `assumptions`.

Verified: 2026-12-28 https://supabase.com/docs/guides/storage/buckets/fundamentals
Verified: 2026-12-28 https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html

## File paths

Path traversal (CWE-22) is sixth in the 2025 CWE Top 25. MITRE's advice is to resolve the path to its canonical form, which "effectively removes '..' sequences and symbolic links", and then check it, and not to rely on stripping characters: that is a denylist, "which may be incomplete". Joining is no protection. `path.join('/data', '../etc/passwd')` leaves the folder, and Python's `os.path.join('/data', '/etc/passwd')` drops the first part.

In code: `fs.readFile(path.join(DIR, req.params.name))`, `open(f"uploads/{file.filename}")`, `res.sendFile(req.query.file)`.

Not a defect when: the server names the file, `res.sendFile` is given a `root`, or the code resolves the path and compares it with the folder plus a separator (`startsWith(DIR + sep)`, `is_relative_to`, `os.Root` in Go).

Verified: 2026-12-28 https://cwe.mitre.org/data/definitions/1435.html
Verified: 2026-12-28 https://cwe.mitre.org/data/definitions/22.html

## Redirects

OWASP: by changing the URL "to a malicious site, an attacker may successfully launch a phishing scam and steal user credentials", and the attempt looks trustworthy because the link starts at the real site. Its advice is to avoid taking the destination from the user, or to map a short name on the server, or else to parse the URL and compare scheme, host and port with an allowlist: "Do not use raw prefix or suffix matching". `startsWith('/')` accepts `//evil.example`, and `startsWith('https://app.example')` accepts `https://app.example.evil.net`.

In code: `res.redirect(req.query.next)`, `RedirectResponse(next)`, `Location: searchParams.get('returnTo')`.

Not a defect when: the code builds `new URL(next, ORIGIN)` and checks `.origin === ORIGIN`.

Verified: 2026-12-28 https://cheatsheetseries.owasp.org/cheatsheets/Unvalidated_Redirects_and_Forwards_Cheat_Sheet.html

## Cross-site requests

CSRF (CWE-352) is third in the 2025 CWE Top 25. OWASP: use the framework's protection, and if there is none, "add CSRF tokens to all state-changing requests (requests that cause actions on the site) and validate them on the backend"; software for modern browsers "may rely on Fetch Metadata headers" with an Origin check as fallback. `SameSite=Lax` helps but does not cover GET routes that write, or a hostile subdomain. WebSocket handshakes carry cookies and no CORS check applies, so OWASP says to "Validate the `Origin` header on every handshake."

This check covers the missing or switched-off defence. Cookie attributes are `access.session-cookie-flags`.

In code: `@csrf_exempt` on an account view, `checkOrigin: false`, `sameSite: 'none'` on a session cookie, a `CheckOrigin` that returns true, a cookie-session Express app with no CSRF middleware.

Not a defect when: the exemption is on a webhook that verifies a signature.

Verified: 2026-12-28 https://cwe.mitre.org/data/definitions/1435.html
Verified: 2026-12-28 https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html
Verified: 2026-12-28 https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html

## CORS

With credentials the server "must not specify the `*` wildcard for the `Access-Control-Allow-Origin` response-header value, but must instead specify an explicit origin" (MDN). Code that hits that error often fixes it by echoing whatever Origin arrives, which grants every site what the wildcard could not. Some libraries do it for you: `cors({ origin: true, credentials: true })` reflects the request's origin, and Starlette (so FastAPI) with `allow_origins=["*"]` and `allow_credentials=True` answers with the caller's own origin.

In code: `res.setHeader('Access-Control-Allow-Origin', req.headers.origin)` next to `Allow-Credentials: true`; `allow_origin_regex=".*"`.

Not a defect when: the origin is compared with a list first, or no cookie or client certificate identifies the user.

Verified: 2026-12-28 https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS
Verified: 2026-12-28 https://raw.githubusercontent.com/encode/starlette/master/starlette/middleware/cors.py

## Code and command execution

OS command injection (CWE-78), code injection (CWE-94) and unsafe deserialization (CWE-502) are ninth, tenth and fifteenth in the 2025 CWE Top 25. OWASP: "The primary defense is to avoid calling OS commands directly", then to pass arguments as a list with no shell. Python: "The pickle module is not secure. Only unpickle data you trust." OWASP LLM05 adds a newer source: "LLM output is entered directly into a system shell or similar function such as exec or eval, resulting in remote code execution." Even without a shell, a value that starts with `-` can be read as an option; put `--` before it.

In code: `` exec(`convert ${file.name} out.png`) ``, `subprocess.run(f"ping {host}", shell=True)`, `eval(req.body.formula)`, `pickle.loads(await request.body())`, `yaml.load(text)`.

Not a defect when: `execFile(bin, [arg])` with a fixed program, `yaml.safe_load`, `JSON.parse`; js-yaml 4's `load` is safe.

Verified: 2026-12-28 https://cwe.mitre.org/data/definitions/1435.html
Verified: 2026-12-28 https://cheatsheetseries.owasp.org/cheatsheets/OS_Command_Injection_Defense_Cheat_Sheet.html
Verified: 2026-12-28 https://cheatsheetseries.owasp.org/cheatsheets/Deserialization_Cheat_Sheet.html
Verified: 2026-12-28 https://docs.python.org/3/library/pickle.html
Verified: 2026-12-28 https://genai.owasp.org/llmrisk/llm052025-improper-output-handling/

## Random secrets

OWASP's Cryptographic Storage cheat sheet lists `Math.random()` as unsafe for security use and gives `crypto.randomBytes()`, `crypto.randomInt()` and `crypto.randomUUID()` in its place; it warns that version 1 UUIDs are "not random". Python's `random` has the same problem and `secrets` is the replacement.

In code: `const code = Math.floor(Math.random() * 1e6)` for a login code, `random.choices(ALPHABET, k=32)` for a session token.

Not a defect when: the value picks a jitter delay, a sample or a display colour.

Verified: 2026-12-28 https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html

## Agent tools

OWASP LLM01: indirect injection happens "when an LLM accepts input from external sources, such as websites or files", and the text changes what the model does. No filter stops all of it, so the limit has to sit in code. LLM06 (Excessive Agency) says to minimise extensions, their functions and their permissions, and to "require a human to approve high-impact actions before they are taken". OWASP's AI Agent Security cheat sheet: "Application logic or a policy engine must make the decision, never the model."

Meta's Agents Rule of Two is a quick test. A session should have "no more than two" of: it processes untrustworthy input, it has access to sensitive systems or private data, it can change state or communicate externally. An agent that needs all three needs a person in the loop.

In code: a tool whose `execute` runs `db.delete`, `sendEmail` or `fetch(url)` in the same loop that reads web pages; a tool that uses a service key where the user's token would do; approval asked for in the system prompt only.

Not a defect when: the tool drafts and a person sends, or the runtime checks an approval tied to the exact arguments.

Verified: 2026-12-28 https://genai.owasp.org/llmrisk/llm01-prompt-injection/
Verified: 2026-12-28 https://genai.owasp.org/llmrisk/llm062025-excessive-agency/
Verified: 2026-12-28 https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html
Verified: 2026-12-28 https://ai.meta.com/blog/practical-ai-agent-security/
