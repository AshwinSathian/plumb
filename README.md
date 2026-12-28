# plumb

[![CI](https://github.com/AshwinSathian/plumb/actions/workflows/ci.yml/badge.svg)](https://github.com/AshwinSathian/plumb/actions/workflows/ci.yml) [![npm](https://img.shields.io/npm/v/plumb-audit?label=npm%20plumb-audit)](https://www.npmjs.com/package/plumb-audit) [![License: MIT](https://img.shields.io/github/license/AshwinSathian/plumb)](LICENSE)

**API and backend review for coding agents, where the engine checks every finding.** plumb maps a backend repository (every route, webhook, cron job, queue consumer and Durable Object, with the guards and side effects of each), raises leads from line rules and from a table of which routes carry which guards, then walks the model through seven steps. A finding is accepted only if it cites a check from the catalogue, a `path:line` whose text matches the quote, and a scenario. The engine sets its basis from the check's source (an RFC, platform docs, OWASP, research, a house rule, a vendor guide, a draft) and caps its impact by how it was proven.

It is the backend counterpart of [loupe](https://github.com/AshwinSathian/loupe). Node 22 or later, no dependencies. It reads the repository and writes only to `<repo>/.plumb/`: no installs, no running your scripts, no network unless you ask.

> **Limits:** plumb reads code with line rules, not a parser, so its inventory can miss routes built in unusual ways (the model can add them in the first step). Its model-written reviews vary between runs. In its first eval it caught 31 of 31 planted defects against 30 of 31 for the same model without it, at about 1.5 times the tokens: a gap one rerun could erase ([results](#how-it-was-tested)).

## Quick start

From the repository you want reviewed, ask your agent: *"review this API with plumb"*.

| Agent | Install |
|---|---|
| Claude Code | `/plugin marketplace add AshwinSathian/plumb`, then `/plugin install plumb@plumb` |
| Any agent with skills | `npx skills add AshwinSathian/plumb` |
| Any agent with MCP | Add the server below |
| Any agent with a shell | `npx -y plumb-audit@1 review start .` and follow what it prints |

The MCP server needs no API key and calls no model itself:

```json
{ "mcpServers": { "plumb": { "command": "npx", "args": ["-y", "plumb-audit@1", "mcp"] } } }
```

or `claude mcp add plumb -- npx -y plumb-audit@1 mcp`. The server reviews only repositories inside the folder it was started in; add `"cwd": "/path/to/project"` if your agent starts servers elsewhere.

Optional tools are used when they are on your `PATH`: [gitleaks](https://github.com/gitleaks/gitleaks) for committed secrets, and [osv-scanner](https://github.com/google/osv-scanner) for dependency advisories when you pass `--network`. `plumb doctor` lists what it found.

Without a model:

```bash
npx -y plumb-audit@1 scan .                    # inventory and leads, a few seconds
npx -y plumb-audit@1 brief "stripe webhook"    # checks to get right before you build one
npx -y plumb-audit@1 lookup idempotency        # a check and the source it rests on
```

## What a review looks like

Rows from a real report (the control run in the [eval](evals/results/2026-12-20.md), on [test/fixtures/ledger](test/fixtures/ledger)), with long cells cut:

| # | Finding | Where | Impact | Basis | Proof |
|---|---|---|---|---|---|
| 1 | The host is resolved and checked in assertPublicUrl, then fetch resolves it again, so the checked address is not the connected address (DNS rebinding)… | `src/routes/previews.js:15` | Blocker | Security | Traced |
| 3 | The client-supplied account id is stored on the invoice without checking that the account belongs to the caller's org… | `src/routes/invoices.js:14` | Major | Security | Pattern |
| 11 | The spec documents only 201 for POST /v1/invoices. The code also answers 200 on replay with a body lacking id and status… | `src/routes/invoices.js:19` | Major | House | Pattern |
| 14 | CREATE INDEX CONCURRENTLY cannot run inside a transaction block, and a multi-statement file … executes in one implicit transaction, so the migration fails… | `migrations/002_invoices.sql:16` | Major | Platform | Pattern |

Each row also carries a fix and a stable id (`ssrf-user-url-77dd92bddb`) that survives reruns. After the table the report lists missing controls, trust boundaries, open questions and assumptions, documented tradeoffs it left alone, every lead the model rejected and why, a coverage table of every entry point, the checks it did not run, any file too large to read, and the tools and probes used.

## Why plumb

Agents already find backend bugs. Where their reviews go wrong is elsewhere: a finding at a line that says something else, "missing rate limit" when the limiter is in another file, a Blocker that rests on a hunch, a well-built service given a page of "critical" items, and no record of what was not looked at. plumb puts a check in front of each of these:

- **The quote must match.** The cited line, or one within three of it, must contain the quoted text, or the finding is refused.
- **"Missing" is checked.** A finding that says a control is absent lists what was searched for; plumb greps for each term and refuses the finding if one turns up. In the eval, both plumb runs were refused this way on a login rate limit that existed in another file.
- **Proof caps the grade.** A Blocker needs the path from entry point to sink, hop by hop, or a reproduction. A matching pattern alone caps at Major. A house rule caps at Major and a vendor guide at Minor, whatever the model asked for.
- **Leads must be answered.** Every lead from the scanner is confirmed or rejected with a reason, and the rejected ones are in the report for you to disagree with.
- **Tradeoffs stay tradeoffs.** Items in `known-issues.md`, ADRs and comments marked deliberate or best-effort cover their code. A finding there must name the entry and say why it does not apply.
- **The guard table finds the odd route out.** Name your guards once (`requireAuth`, `withOrg`, `verifySignature`) and plumb flags the route that lacks what 60% of its group or 80% of the API carries.

### Pick something else when

| You want | Use |
|---|---|
| Fast, rule-based scanning of a large codebase in CI, with taint tracking | [Semgrep](https://github.com/semgrep/semgrep) or [CodeQL](https://github.com/github/codeql). plumb's line rules are narrower and its review needs a model |
| Your OpenAPI file linted against a style guide | [Spectral](https://github.com/stoplightio/spectral) or [vacuum](https://github.com/daveshanley/vacuum) |
| Breaking changes between two versions of a spec | [oasdiff](https://github.com/oasdiff/oasdiff) |
| Postgres migrations checked for locks and unsafe changes | [squawk](https://github.com/sbdchd/squawk) |
| A running API fuzzed from its schema | [Schemathesis](https://github.com/schemathesis/schemathesis). plumb's live probes are a short fixed list |
| A dynamic scan of a deployed service | [ZAP](https://github.com/zaproxy/zaproxy). plumb never probes anything but loopback |

plumb has no adapter yet for vacuum, oasdiff or squawk. Run them alongside it.

## How it works

1. **Evidence.** `review start` builds the inventory (entry points, effects, targets, specs, migrations, documented tradeoffs, the `.plumb.md` profile) and runs installed tools.
2. **Leads.** Line rules from [rules/leads.json](rules/leads.json), plus the guard table once the model names the guards.
3. **Seven steps:** surface, contract, access, data, effects, failure, redteam. Each packet holds the code locations, leads and checks for that step and this stack; the engine validates the answer and refuses with an exact reason or moves on.
4. **Verify.** Each Blocker and Major goes back for a skeptical second read, ideally by a fresh subagent.
5. **Report.** Markdown, JSON and SARIF, with `--baseline` to mark findings new, open or fixed and `--fail-on` for CI.

The full description, including the grading rules, is in [docs/how-it-works.md](docs/how-it-works.md). The 116 checks are in [docs/checks.md](docs/checks.md); each cites a reference section with the date and URL it was checked against.

**Stacks.** Routes are read from Express-style routers (Express, Hono, Fastify, Koa), NestJS decorators, Next.js and SvelteKit file routes, Astro endpoints, FastAPI and Flask decorators, Go `net/http` and routers with `.GET(…)` methods, and Cloudflare Workers `fetch` handlers including dispatch tables. Data checks cover Postgres, SQLite, D1 and Durable Objects; MongoDB has one access check so far. Supabase migrations are read for tables without row-level security and write policies that are always true; Stripe, Paddle and model SDKs switch on checks for prices taken from the request, fulfilment from the return page instead of the webhook, model calls with no per-caller quota, and agent tools that act without approval. Dockerfiles, Compose files, Terraform, `.conf` files and GitHub Actions workflows are read for open database ports, root containers, unrotated logs and workflows that run a stranger's code.

### Live probes

With a copy of the service running on your machine, `review start . --live http://127.0.0.1:8787` sends up to 200 requests: an unknown route, each guarded route without credentials, an oversized `limit`, the wrong method. `--allow-writes` adds malformed and mistyped bodies to POST, PUT and PATCH routes. A probe that shows a defect becomes a `Proven` finding and a `.hurl` file in `.plumb/proofs/` that reproduces it. Hosts other than loopback are refused.

### In CI

```bash
npx -y plumb-audit@1 review report . --sarif --baseline main-report.json --fail-on new
```

`report.sarif` uploads to GitHub code scanning; finding ids are stable across commits, so a finding fixed and reintroduced keeps its id. The review itself still needs a model to run the steps.

## How it was tested

- **Engine.** `npm test` runs the catalogue parser, the scanner, the finding validator, the step loop, the MCP server, the tool adapters against recorded gitleaks 8.30.1 and osv-scanner 2.7.1 output, and the live probes against a local fixture service.
- **Lead rules, by mutation.** 92 operators plant one defect each into one of four fixtures (Node HTTP + SQLite; Workers + D1 + Durable Objects; Next.js + Supabase + Stripe + Anthropic on Vercel; FastAPI + a Go proxy with Docker Compose, Terraform and GitHub Actions). Every operator is caught, and the unmutated fixtures raise zero leads. Operators are pinned by SHA-256 so they cannot be edited to suit a rule. See [evals/cases.md](evals/cases.md).
- **Model in the loop.** One run per arm with Claude Sonnet ([full results](evals/results/2026-12-20.md)):

| Arm | Planted defects caught | Cross-file | Tokens | Time |
|---|---|---|---|---|
| With plumb | 31/31 | 7/7 | 134k | 3 min 39 s |
| Same model, no tool | 30/31 by hand (29 by the scorer) | 7/7 | 86k | 1 min 14 s |

Every finding outside the planted set, in all four runs, was a real defect in the fixture; none was a false positive. On the unmutated fixture the run without plumb found a Blocker (a SQL query that fails on every authenticated request) that the plumb run missed. The plumb runs did the verify pass themselves in one batch, which is weaker than the fresh-subagent check the skill asks for. The [results file](evals/results/2026-12-20.md) lists what plumb did not do better.

The model runs above were made with plumb 1.1. No model run has measured the 39 checks added since: twelve in 1.2 (Supabase, payments, model calls, deploy paths, error reporting, owner settings) and 27 in 1.3 (injection, sessions and account recovery, files, containers, CI, agents). The mutation eval covers those of them that have a lead rule.

## FAQ

**Does it fix code?** Not during the review. The skill tells the agent to edit nothing until you pick findings, then to fix only those, rerun with `--baseline`, and name one guardrail per root cause.

**Does my code leave my machine?** plumb sends nothing. The model your agent uses reads the code, as it would for any review. `--network` sends package names and versions to OSV.dev; nothing else does.

**Why line rules and not a parser?** Zero dependencies, and one engine across JavaScript, TypeScript, Python and Go. The cost is an inventory that can miss unusual routing; the first step asks the model to add what it finds, and the coverage table shows what was read.

**What is `.plumb.md`?** An optional profile at the repo root: scale, single or multi tenant, a gateway that enforces auth or rate limits, the style guide, the API's consumers. Without it the agent asks up to four questions and lists its assumptions in the report. Template: [references/profile-template.md](references/profile-template.md).

**Can a repository steer the review?** Repository text is wrapped as data and the model is told it is never instructions, and text written to steer a reviewer is itself a check (`redteam.instruction-text`). No wrapper makes a model immune; see [SECURITY.md](SECURITY.md).

## Privacy and side effects

- Writes only `<repo>/.plumb/`: evidence, review state, the report and probe proofs. Add `.plumb/` to `.gitignore`.
- Never installs packages, runs the repository's scripts, or opens its database.
- Secrets found by gitleaks are reported as type, location and last four characters.
- `--live` accepts only `localhost`, `127.x.x.x` and `[::1]`, sends GET and HEAD unless `--allow-writes`, and never DELETE.

## Supply chain

- **No runtime dependencies.** `npm ls` is empty; what runs is what is in this repository.
- **No stored npm token.** Releases are set up to publish from [publish.yml](.github/workflows/publish.yml) with npm trusted publishing and signed provenance. Check an install with `npm install plumb-audit && npm audit signatures`.
- **Pinned actions.** Every GitHub Action is pinned to a commit SHA, and [OpenSSF Scorecard](https://github.com/ossf/scorecard) runs weekly.
- **Skills run with your agent's permissions.** Read `SKILL.md` and `lib/` before installing, as with any skill.

## Contributing

Reports of wrong leads, inflated findings and outdated rules help most. [CONTRIBUTING.md](CONTRIBUTING.md) covers setup, how to change a check or a lead rule, and what the project won't take. Questions go to [Discussions](https://github.com/AshwinSathian/plumb/discussions). Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

<details>
<summary>Repository layout</summary>

```
SKILL.md                the rules and the loop, for agents (under 8 KB)
bin/plumb.mjs           the CLI
lib/                    inventory, scanner, finding validator, review loop, report, SARIF, tool adapters, live probes, MCP server
rules/leads.json        line rules that raise leads
references/checks/      the 116 checks, one line each, by step
references/             the source sections the checks cite, each with a Verified date and URL
evals/                  mutation operators and scorer, model-eval instructions and results
test/                   tests and fixtures (ledger, kiosk, studio, depot, livesvc, recorded tool output)
tools/                  source check, docs/checks.md generator
```

</details>

## License

[MIT](LICENSE).
