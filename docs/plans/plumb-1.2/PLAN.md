# plumb 1.2: the stack most new apps ship on, and the settings no repo shows

Status: done 2026-12-20. Inputs: a screen recording ("Your app isn't ready for 1,000 users: ten things that will expose it", 7 min), three research passes (primary sources, defect literature, comparable tools) and a fourth pass that re-fetched every quote below as raw text.

## What the recording asks for, and where plumb stood

| # | Item in the recording | plumb 1.1 | 1.2 |
|---|---|---|---|
| 1 | Race condition on the last ticket | `data.check-then-act` and a lead | unchanged |
| 2 | N+1 queries | `data.n-plus-one`, no lead | lead `query-per-item`, also Supabase `.from().select()` |
| 3 | No error tracking | nothing | `failure.errors-unreported`, `failure.resume-after-crash` with a lead |
| 4 | No rate limit, worse on AI routes | `access.rate-limit-auth-paths` | `access.paid-call-unmetered` with a lead |
| 5 | Slow work inside the request | nothing | `effects.slow-work-in-request`, two leads (webhook, email) |
| 6 | No spend alerts | nothing (not in the repo) | owner check `surface.spend-cap` |
| 7 | No rollback | nothing (not in the repo) | owner check `surface.rollback-ready` |
| 8 | Building on the live database | `data.migration-expand-contract` for renames | `surface.prod-data-reachable` with a lead on deploy scripts and CI |
| 9 | Missed Stripe webhooks | signature and dedupe only | `access.fulfil-from-webhook`, `access.price-from-server`, leads for both |
| 10 | Backups never restored | nothing (not in the repo) | owner check `data.restore-drill` |

Research added two classes the recording does not name but the 2025–26 record does: Supabase tables reachable without row-level security (CVE-2025-48757: 303 endpoints across 170 projects; Wiz on Moltbook, 2026) and privileged keys under a browser-exposed prefix (Escape: service keys "trivially retrievable from frontend bundles"). Both get checks and leads.

## Decisions

| Decision | Rejected | Reason |
|---|---|---|
| Owner checks: `[owner]` evidence, listed in their own report section with the platforms plumb detected | Leaving spend caps, rollback and restore drills out; or reporting them as "not checked" | Three of the recording's ten items are dashboard settings. "Not checked" reads as a gap in the review; "ask the owner" is what is true. |
| A third fixture, `studio` (Next.js, Supabase, Stripe, Anthropic, Vercel cron) | Adding the new leads to `ledger` | The new rules need code in that stack, and each lead needs a clean decoy that the other fixtures cannot provide. |
| A refuted verdict must cite the defence (`where` and `quote`) | Free-text `why` | Taken from Anthropic's claude-security verifier: "refute only with a mitigation you located and read". The engine already validates quotes. |
| `--baseline` splits "fixed" from "not found again, code unchanged" | Calling every absent finding fixed | claude-security re-checks the last report for the same reason: a model miss must not read as a fix. |
| `get-writes` skips routes that check `CRON_SECRET` | Keeping it | Vercel cron calls a path with GET; the lead was a false positive on every Vercel cron route. |
| Supabase CLI: match `db reset --remote` and the deprecated `--linked` and `--db-url` | `--linked` only | CLI v3 renamed the flag. |
| Drizzle: only `push --force` is a lead | All `drizzle-kit push` | Drizzle's page endorses `push` for production; only `--force` auto-accepts data loss. |
| No lead for "no error reporter in the repo" | A repo-level absence lead | A lead needs a line to point at. The check stays; the model answers it. |

## Not taken, and why

- Go server timeouts (gosec G112), blocking calls in `async def`, unanchored allowlist regexes, WebSocket origin checks, foreign SARIF as leads, diff-mode removed-guard leads: worth doing, but each needs a fixture in a stack plumb's fixtures do not cover yet, or more engine work than this release. Listed for 1.3.
- Output and log injection: the literature pass found evidence against RESEARCH.md §2.2 for HTML and logs, but Anthropic's own reviewer filters log spoofing as noise. Left out until a fixture shows a real case.
- Max-token caps cited to OWASP LLM10: the page has no such wording. The output cap rests on the provider docs instead.

## Slices

1. Lead `query-per-item` and its operator. [done]
2. `studio` fixture, clean: zero leads. [done]
3. New checks and reference sections, every quote re-fetched. [done]
4. New lead rules, one operator each, pinned. [done]
5. Owner checks: inventory `platforms`, packet line, report section. [done]
6. Verifier must cite the defence; baseline split. [done]
7. README, SKILL.md, CHANGELOG, version 1.2.0. [done]
