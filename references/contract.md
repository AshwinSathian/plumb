# API contract

What an HTTP API promises its clients, which source decides each rule, and how a broken promise shows up in code.

## Source precedence

Protocol law comes first. RFC 9110 defines what methods and status codes mean, and no house style can override it. Next comes the API's own declared convention, then the ecosystem guide it follows, then cross-vendor consensus. The guides disagree, so a finding must name the one the API chose. Google AIP-185 puts the major version in the URI path ("v1"). Zalando rule #115 says "MUST not use URL versioning" and uses media type versioning instead. Microsoft Azure requires an `api-version` query parameter and says "DO NOT include a version number segment in any operation path". None of the three is wrong. Each is right for the APIs that adopt it. Internet-Drafts show direction, not requirements. The IETF boilerplate says it is inappropriate to cite them other than as work in progress.

In code: a reviewer flags `/v1/orders` as wrong because one guide forbids path versions, though the API documents path versioning.

Not a defect when: the API follows a different guide consistently and says which one.

Verified: 2026-12-20 https://www.rfc-editor.org/rfc/rfc9110.html
Verified: 2026-12-20 https://google.aip.dev/185
Verified: 2026-12-20 https://opensource.zalando.com/restful-api-guidelines/
Verified: 2026-12-20 https://github.com/microsoft/api-guidelines/blob/vNext/azure/Guidelines.md
Verified: 2026-12-20 https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/

## Status codes

RFC 9110 §15.3 says a 2xx means the request was "successfully received, understood, and accepted". A failure belongs in 4xx (§15.5, client erred) or 5xx (§15.6, server erred). A 200 with `{"error": ...}` hides the failure from caches, retries, monitors and generated clients. Some protocols carry errors in the body on purpose. JSON-RPC 2.0 is transport agnostic and puts failures in an `error` member. MCP reports tool execution errors in a result with `isError: true`. In the GraphQL-over-HTTP draft, partial results with `errors` stay 2xx (it proposes 294), while request errors get 4xx or 5xx. 207 Multi-Status (RFC 4918 §11.1) and 202 Accepted (RFC 9110 §15.3.3) report per-item or pending outcomes. Node's `response.statusCode` defaults to 200, and Express `res.json` only sends the body. So a JSON error sent without setting a status goes out as 200. The Fetch `Response.json()` static also defaults to status 200.

In code: `catch (e) { res.json({ error: e.message }) }` or `return Response.json({ error })` with no status.

Not a defect when: the endpoint speaks JSON-RPC, MCP or GraphQL, or returns 202 or 207 by design.

Verified: 2026-12-20 https://www.rfc-editor.org/rfc/rfc9110.html
Verified: 2026-12-20 https://www.rfc-editor.org/rfc/rfc4918.html
Verified: 2026-12-20 https://www.jsonrpc.org/specification
Verified: 2026-12-20 https://modelcontextprotocol.io/specification/2025-11-25/server/tools
Verified: 2026-12-20 https://graphql.github.io/graphql-over-http/draft/
Verified: 2026-12-20 https://nodejs.org/api/http.html
Verified: 2026-12-20 https://raw.githubusercontent.com/expressjs/express/master/lib/response.js
Verified: 2026-12-20 https://developer.mozilla.org/en-US/docs/Web/API/Response/json_static

## Error shape

Clients write one error handler. If routes return different error bodies, that handler breaks on some of them. Framework defaults count too: a body-parser failure, a 404 fallthrough or an unhandled exception that returns HTML or a different JSON shape is part of the contract. RFC 9457 Problem Details defines the members `type`, `status`, `title`, `detail` and `instance`, served as `application/problem+json`. It obsoletes RFC 7807. Zalando rule #176 requires it. Google AIP-193 uses `google.rpc.Status` with `code`, `message` and `details` instead. Which schema to use is the API's own choice. Using the same one everywhere is the rule.

In code: handlers send `{ error: "..." }` while validation middleware sends `{ message, errors: [] }` and the default 404 sends Express's HTML page.

Not a defect when: one shape is used everywhere, even a home-grown one, and the spec documents it.

Verified: 2026-12-20 https://www.rfc-editor.org/rfc/rfc9457.html
Verified: 2026-12-20 https://opensource.zalando.com/restful-api-guidelines/
Verified: 2026-12-20 https://google.aip.dev/193

## Error internals

Error responses must not carry stack traces, SQL text or server file paths. Zalando rule #177 ("MUST not expose stack traces") says traces leak implementation details and can show attackers where the vulnerabilities are. The OWASP Error Handling cheat sheet shows a stack trace and a SQL error with the install path as examples of disclosure. It recommends a global error handler that returns a generic response and logs the details on the server. OWASP API8:2023 lists "Error messages include stack traces, or expose other sensitive information" as a misconfiguration.

In code: `res.status(500).json({ error: err.stack })`, `detail: err.message` from a database driver, or Python `traceback.format_exc()` in the body.

Not a defect when: the detail is a validation message written for the client, or the server runs only in local development.

Verified: 2026-12-20 https://opensource.zalando.com/restful-api-guidelines/
Verified: 2026-12-20 https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html
Verified: 2026-12-20 https://owasp.org/API-Security/editions/2023/en/0xa8-security-misconfiguration/

## Pagination

AIP-158 says collections "must provide pagination at the outset, as it is a backwards-incompatible change to add pagination to an existing method". AIP-180 explains why: old clients that got everything will assume a first page is the whole list. The server sets the cap. AIP-158 says an over-large `page_size` should be coerced down to the maximum. AIP-158 also allows an optional `skip` field alongside page tokens, so offset-style access is not banned. Zalando rule #160 prefers cursor-based pagination. Offset paging can duplicate or drop rows when data changes between requests, and it is slow on very big or sharded data sets. Offset still has wider framework support and allows jumping to a page.

A cap needs a floor too. SQLite documents that "if the LIMIT expression evaluates to a negative value, then there is no upper bound on the number of rows returned", so `Math.min(limit, 100)` alone lets `limit=-1` read the whole table; a fractional value makes SQLite raise `datatype mismatch`, which becomes a 500.

In code: `app.get('/orders', () => db.order.findMany())` with no `take`, or `limit = req.query.limit` passed through with no maximum. Or `Math.min(Number(q.limit) || 20, 100)` with no lower bound.

Not a defect when: the list is fixed-size by design (an enum, a config table), or it is a small admin list using offset.

Verified: 2026-12-20 https://www.sqlite.org/lang_select.html
Verified: 2026-12-20 https://google.aip.dev/158
Verified: 2026-12-20 https://google.aip.dev/180
Verified: 2026-12-20 https://opensource.zalando.com/restful-api-guidelines/

## Input validation

Parse untrusted input with a schema at the boundary, before any business logic or storage. The OWASP Input Validation cheat sheet says to validate syntax and semantics, set required and additional properties, and reject invalid requests instead of continuing with partly checked data. It also says to apply size limits before parsing. OWASP API4:2023 Unrestricted Resource Consumption calls for a maximum string length, a maximum array element count and a maximum upload size on all incoming data. Get the rules right before release. AIP-180 notes that a more restrictive format makes a request "that would previously have succeeded" fail. The Azure guidelines call making an optional field required a breaking change.

In code: `const { items } = req.body` used directly, a zod schema with `z.array(x)` and no `.max()`, or `z.string()` with no length bound. In Python, a Pydantic model with unbounded `list[str]`.

Not a defect when: a gateway or framework limit already bounds the field and is configured in the repo.

Verified: 2026-12-20 https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html
Verified: 2026-12-20 https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/
Verified: 2026-12-20 https://google.aip.dev/180
Verified: 2026-12-20 https://github.com/microsoft/api-guidelines/blob/vNext/azure/Guidelines.md

## Mass assignment

Never bind a request body straight into a model write, and never return raw database rows. OWASP API3:2023 Broken Object Property Level Authorization (formerly "Mass Assignment") says to avoid functions that bind client input into objects and to allow changes only to properties the client should update. It also says to pick the properties you return instead of serialising whole objects. The OWASP Mass Assignment cheat sheet recommends Data Transfer Objects that hold only the fields a caller may edit.

In code: `prisma.user.update({ where: { id }, data: req.body })`, `{ ...req.body }` spread into an insert, or `res.json(await db.user.findFirst())` with the password hash still in the row. In Python, `User(**request.json)`.

Not a defect when: the body was parsed by a strict schema that lists only editable fields and rejects unknown ones.

Verified: 2026-12-20 https://owasp.org/API-Security/editions/2023/en/0xa3-broken-object-property-level-authorization/
Verified: 2026-12-20 https://cheatsheetseries.owasp.org/cheatsheets/Mass_Assignment_Cheat_Sheet.html

## Spec agreement

The published spec and the running code must agree on paths, methods, status codes and schemas. Clients and code generators trust the spec. Zalando rule #100 requires API first (define the API in OpenAPI before coding) and rule #101 requires OpenAPI specifications under version control. Code-first teams generate the spec from code instead. Either works. What matters is that a CI step checks the two agree, for example oasdiff comparing the committed spec against one generated from the code, or a contract test that calls routes and validates responses against the spec.

In code: the spec lists `GET /users/{id}` returning 200 and 404, while the handler also returns 403, or the route was renamed to `/accounts/{id}`.

Not a defect when: the repo ships no spec and does not claim one.

Verified: 2026-12-20 https://opensource.zalando.com/restful-api-guidelines/
Verified: 2026-12-20 https://github.com/oasdiff/oasdiff

## Breaking changes

Google AIP-180 lists changes that break clients within a major version. Removing a field, enum value or method breaks them. Renaming is equivalent to remove-and-add. Changing a field's type breaks them, even if wire-compatible. So does adding a new required field to a request, or changing a default value. AIP-180 allows adding enum values to response enums "with caution", because client code may not handle new values. Zalando rule #112 is stricter. It treats extending a JSON schema `enum` as an incompatible change, and recommends an "Extensible enum" documented with `examples` when the list may grow. oasdiff compares two OpenAPI specs; its `breaking` command shows only the changes that break existing clients.

In code: a PR deletes `customerName` from a response type, or changes `id: number` to `id: string`.

Not a defect when: the change ships under a new major version, or the API is internal and every client deploys with it.

Verified: 2026-12-20 https://google.aip.dev/180
Verified: 2026-12-20 https://opensource.zalando.com/restful-api-guidelines/
Verified: 2026-12-20 https://github.com/oasdiff/oasdiff

## Path style

Guides disagree on actions in URLs. Zalando rule #141 says "MUST keep URLs verb-free", and rule #138 says to model actions as resources, such as `PUT /article-locks/{article-id}` instead of a lock action. Google AIP-136 allows custom methods. The URI uses a `:` followed by the verb, as in `POST /v1/books/{book}:archive`, and the HTTP method must be GET or POST. Azure also allows `:` in a path segment only to mark an action operation. The rule is one consistent style across the API.

In code: one router has `POST /orders/{id}/cancel`, another `POST /orders/{id}:cancel`, and a third `POST /order-cancellations`.

Not a defect when: the API is RPC or GraphQL, where paths are not resources.

Verified: 2026-12-20 https://opensource.zalando.com/restful-api-guidelines/
Verified: 2026-12-20 https://google.aip.dev/136
Verified: 2026-12-20 https://github.com/microsoft/api-guidelines/blob/vNext/azure/Guidelines.md

## Throttling

When a client exceeds a rate limit, answer 429 Too Many Requests (RFC 6585 §4). The response "MAY include a Retry-After header". Retry-After (RFC 9110 §10.2.3) holds an HTTP-date or a number of seconds. Zalando rule #153 makes 429 plus headers mandatory and prefers seconds. `X-RateLimit-*` headers are not standardised. Zalando's `X-RateLimit-Reset` is relative seconds, while GitHub's `x-ratelimit-reset` is UTC epoch seconds. GitHub may also return 403 for a rate limit. The IETF `RateLimit` and `RateLimit-Policy` fields are still an Internet-Draft, draft-ietf-httpapi-ratelimit-headers-12, last updated 2026-11-20.

In code: a limiter that returns 403 or 500 when the bucket is empty, or a 429 with no Retry-After.

Not a defect when: the API documents a vendor convention like GitHub's and keeps to it.

Verified: 2026-12-20 https://www.rfc-editor.org/rfc/rfc6585.html
Verified: 2026-12-20 https://www.rfc-editor.org/rfc/rfc9110.html
Verified: 2026-12-20 https://opensource.zalando.com/restful-api-guidelines/
Verified: 2026-12-20 https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api
Verified: 2026-12-20 https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/

## Safe methods

GET, HEAD, OPTIONS and TRACE are safe (RFC 9110 §9.2.1). The client does not request or expect any state change. Crawlers, link prefetchers and caches rely on this, and they will fire a GET that deletes or charges something without anyone asking.

In code: `app.get('/users/:id/delete', ...)`, `router.get('/logout')` that destroys a session, or a Go `http.HandleFunc("/approve", ...)` that writes on any method.

Not a defect when: the side effect is one the client did not ask for, such as access logging, metrics or cache fills. RFC 9110 §9.2.1 names logging as still safe.

Verified: 2026-12-20 https://www.rfc-editor.org/rfc/rfc9110.html

## Money and numbers

Never carry money as a binary float. Stripe takes amounts as integers in the currency's minor unit: 1000 charges 10 USD, and 10 charges 10 JPY because JPY is zero-decimal. Zalando rule #173 uses a money object with `amount` and an ISO 4217 `currency`. The amount is a JSON number with format `decimal`, and the rule warns never to convert it to float or double. For large integers, RFC 8259 §6 says only integers in [-(2**53)+1, (2**53)-1] are interoperable. I-JSON (RFC 7493 §2.2) recommends encoding numbers beyond that range as JSON strings.

In code: `price: number` summed with `+` in JavaScript, `parseFloat(amount)`, a Python `float` price, or a 64-bit snowflake ID sent as a JSON number.

Not a defect when: the value is a count or measurement where rounding is acceptable, or IDs stay below 2^53.

Verified: 2026-12-20 https://docs.stripe.com/currencies
Verified: 2026-12-20 https://opensource.zalando.com/restful-api-guidelines/
Verified: 2026-12-20 https://www.rfc-editor.org/rfc/rfc8259.html
Verified: 2026-12-20 https://www.rfc-editor.org/rfc/rfc7493.html

## Output escaping

Cross-site scripting (CWE-79) is first in the 2025 CWE Top 25. Frameworks escape by default, so the defect sits where code opts out. OWASP's XSS cheat sheet names "React's `dangerouslySetInnerHTML` without sanitizing the HTML", asks for output encoding "to safely display data exactly as a user types it in", and says "When an application needs to accept user-authored HTML, use a maintained HTML sanitizer." Input validation does not replace either. OWASP LLM05 adds that text from a model needs the same treatment.

In code: `dangerouslySetInnerHTML={{ __html: comment.body }}`, `v-html="bio"`, `el.innerHTML = reply`, `` res.send(`<h1>${name}</h1>`) ``, `mark_safe(user.bio)`.

Not a defect when: the value goes through DOMPurify, sanitize-html, nh3 or bleach on the way, or it is a constant.

Verified: 2026-12-28 https://cwe.mitre.org/data/definitions/1435.html
Verified: 2026-12-28 https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html
Verified: 2026-12-28 https://genai.owasp.org/llmrisk/llm052025-improper-output-handling/
