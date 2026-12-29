# Changelog

All notable changes to plumb. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## Unreleased

- The skill description was 1,323 characters and the Agent Skills spec allows 1,024, so an agent that enforces the limit could cut it or refuse the skill. It is 1,012 now, and a test holds the limit.

## 1.3.2 (2026-12-28)

- The start summary in 1.3.1 printed file names outside the `<repo-data>` wrapper, where a crafted name could read as an instruction to the model. They are inside it now.

## 1.3.1 (2026-12-28)

- A Dockerfile of blank lines could still stall a review: two whole-file patterns took about 5 and 11 seconds per 100 KB. Whole-file patterns are now timed in a test.
- Source files with lines over 1,000 characters are named in the start summary and the report, because leads cover only the start of such a line.

## 1.3.0 (2026-12-28)

Security fixes in plumb itself. If you review repositories you do not trust, upgrade.

- A symbolic link at `.plumb`, or a symbolic or hard link at a file inside it, made plumb write outside the repository or overwrite the file the link pointed at. Symbolic links there are now refused, and files are replaced instead of written through.
- `--diff` ran programs a repository's git config names: `core.fsmonitor`, and the transport of a repository that says it is a partial clone. git now runs with those, hooks, filters and external diff programs switched off, which needs git 2.31 or later. A `core.worktree` outside the repository is refused.
- A path given to the MCP server could leave its folder through a symbolic link. Real paths are compared now.
- Eight lead patterns took more than 2.5 seconds each on a 200 KB crafted line, and one 70-character line (an unclosed quote followed by escapes) could hang a review. Patterns now read one line at a time, up to 1,000 characters, and the slow ones are rewritten.

New checks (27, for 116 in all; 23 have lead rules).

- Injection: `data.sql-parameterised`, `contract.html-escaped`, `access.input-executed`, `access.path-from-input`. plumb 1.0 left these out because agent-written code rarely had them. A 2026 audit of 200 deployed AI-built apps ([arXiv 2606.23130](https://arxiv.org/abs/2606.23130)) found injection in 54% of them.
- Sessions and accounts: `access.session-ended-on-server`, `access.recovery-token-once`, `access.account-enumeration`, `access.csrf-defence` (split from `access.session-cookie-flags`), `access.cors-credentials`, `access.redirect-allowlist`, `access.secret-random`.
- Deployment: `surface.datastore-public`, `surface.debug-mode`, `surface.files-served`, `surface.container-root`, `surface.browser-headers`, `surface.server-timeouts` (Go), `access.storage-private`, `data.app-role-limited`, `failure.graceful-shutdown`, `failure.log-growth`, `effects.event-loop-blocked` (Python).
- CI: `surface.ci-untrusted-code`, for workflows that hold secrets and run a pull request's code or paste its title into a script.
- Agents: `access.agent-tools-bounded`, for tools that delete, send or pay with no approval in code.
- Owner checks: `surface.owner-mfa`, `surface.ssh-keys-only`, `effects.email-authenticated`.

Engine.

- Reads Dockerfiles, Compose files, Terraform, `.conf` files and `sshd_config`. New targets `container`, `ci` and `email`.
- `--diff` includes files git does not track yet, and works from a subfolder of a monorepo and with quotes or backslashes in file names.
- Files too large to read are named in the start summary and the report.
- The tool ledger says when a repository's own gitleaks config or ignore file was applied, since it can hide a secret.
- `list-unbounded` no longer fires on a lookup by a prefixed id (`WHERE p.id = ?`).
- A fourth fixture, `depot` (FastAPI, Go, Docker Compose, Terraform, GitHub Actions). 29 new lead rules and 38 new operators: 92 operators, all caught; 0 leads on the unmutated fixtures. No model run has measured the new checks yet.

## 1.2.0 (2026-12-20)

- Twelve new checks, nine with lead rules. Supabase: `access.rls-enabled` (a table in an exposed schema without row-level security, or a write policy that is always true). Keys: `access.secret-to-client` (a secret behind `NEXT_PUBLIC_`, `VITE_` and similar prefixes). Payments: `access.price-from-server` (an amount or paid status taken from the request), `access.fulfil-from-webhook` (access granted from the return page with no webhook handling the payment). Model APIs: `access.paid-call-unmetered` (no per-caller quota on a route that calls a paid model). `effects.slow-work-in-request` (a webhook or request waiting on email, model or third-party calls before it answers). `surface.prod-data-reachable` (a deploy script or CI job that resets the database or accepts data loss). `failure.errors-unreported` and `failure.resume-after-crash`.
- Owner checks: `surface.spend-cap`, `surface.rollback-ready` and `data.restore-drill` cover settings no repository shows. The report lists them in a "For the owner" section with the hosts and paid providers found in the dependencies and config, instead of as not checked.
- New lead `query-per-item` for `data.n-plus-one`: a query inside a loop over a result set, including Supabase `.from().select()`.
- A refuted verdict must cite the defence it found (`where` and `quote`), checked like a finding's quote.
- `--baseline`: a finding missing from this run counts as fixed only if the code around it changed. If the quoted statement and the lines around it are unchanged, it is listed as not found again.
- Model and payment SDK calls (`messages.create`, `chat.completions.create`, `stripe.*.create`) count as outbound calls, not database writes. Before, a route that saved a model's answer raised a false `multi-write-no-tx` lead.
- `get-writes` no longer fires on cron routes that check `CRON_SECRET`: Vercel Cron calls its path with GET.
- `plumb brief` considers every target, so briefs for Workers, Durable Objects, Supabase, payments and model APIs include their own checks.
- New targets `supabase`, `payments` and `llm`; a third fixture, `studio` (Next.js, Supabase, Stripe, Anthropic, Vercel cron). 54 operators, all caught; 0 leads on the unmutated fixtures.

## 1.1.0 (2026-12-20)

- New check `failure.main-path-broken` for code that fails on its main path (a query the database rejects, a message built from the wrong field), sourced to CWE-684. In the first eval the model had to file these under unrelated `redteam` checks.
- New lead rule `limit-no-floor` (`contract.page-size-capped`): a page size capped from above only. SQLite reads a negative `LIMIT` as no limit, and a fraction raises `datatype mismatch`.
- New lead rule `pg-concurrent-in-tx` (`data.migration-lock`): `CREATE INDEX CONCURRENTLY` in a migration file with other statements, which runs inside a transaction block and fails.
- Lead rules can require a pattern in the file (`requireFile`).
- `plumb lookup` takes a check's short name (`page-size-capped`) or a finding id from a report (`page-size-capped-c65dcd09bd`) as well as the full id.
- The `ledger` and `kiosk` fixtures no longer carry the real defects the first eval found in them (ambiguous session query, falsy JSON bodies, empty outbox mail, unscoped invoice account, query-string limiter key, unfloored page sizes, concurrent index in a multi-statement migration). 42 operators, all caught; 0 leads on the unmutated fixtures.
- Publishing runs in a GitHub environment that only `v*` tags can deploy to, and a test keeps the npm tarball to the files the package needs.

## 1.0.1 (2026-12-20)

- `plumb --version` prints the version instead of the help text.
- `--diff` refuses a base ref that git could read as an option, and step packets escape repo text that would close their `<repo-data>` wrapper.

## 1.0.0 (2026-12-20)

First release.

- Review loop over seven steps (`surface`, `contract`, `access`, `data`, `effects`, `failure`, `redteam`), driven from the CLI (`plumb review …`), an MCP server (`plumb mcp`) or the skill.
- Inventory of routes, webhooks, cron and queue consumers and Durable Objects for Express-style routers, NestJS, Next.js, Astro, SvelteKit, FastAPI and Flask, Go `net/http` and Cloudflare Workers, with each entry's effects.
- 76 checks, each citing a source section with a dated `Verified:` line. Basis comes from the check; grades are capped by the check, the basis and the proof (`Traced`, `Pattern`, `Absent`, `Proven`).
- Finding validation: quotes must match the cited line, `Absent` findings are refused when a searched term exists in the code, documented tradeoffs cover their code, hedged wording is refused.
- Lead rules in `rules/leads.json` and a guard matrix built from the guard names the model gives.
- Adapters for gitleaks 8.30 and osv-scanner 2.7 (network only with `--network`). squawk, oasdiff and vacuum are listed by `plumb doctor` but have no adapter yet.
- Live probes against a loopback service (`--live`), read-only unless `--allow-writes`, with `.hurl` reproductions.
- Second-look verification for Blockers and Majors, stable finding ids, `--baseline`, `--fail-on` and SARIF output.
- Mutation eval: 40 operators over two fixtures, pinned by SHA-256.
