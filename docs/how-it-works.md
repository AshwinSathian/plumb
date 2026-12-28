# How plumb works

plumb splits a review between a deterministic engine and a model. The engine does what code does well: finding every entry point, matching line patterns, checking that a quoted line exists, applying grade caps, diffing against a baseline. The model does what it does well: reading a handler and its helpers and deciding whether a lead is a real defect. Neither is trusted with the other's job.

## 1. Evidence

`plumb review start <repo>` reads the repository once and writes `.plumb/evidence.json`:

- **Entry points.** Routes (Express-style `app.get`/`router.post`, NestJS decorators, Next.js and Astro file routes, FastAPI and Flask route decorators, Go `http.HandleFunc` and `mux.Handle`, Workers `fetch` handlers including dispatch tables), webhooks, cron and queue consumers, and Durable Object classes. Each gets an id (`R3`, `W1`) and a handler location.
- **Effects.** For each entry, the lines in its handler region (and one hop into helpers defined in the same file) that write to a database, call out over the network, send mail or enqueue work.
- **Targets.** The stack it detected (`node`, `workers`, `d1`, `postgres`, `openapi`, `container`, `ci`, `email` and so on). Checks whose targets do not match are never shown to the model.
- **Specs, migrations and documents.** OpenAPI files, SQL migrations, READMEs, ADRs and `known-issues` files.
- **Kept-on-purpose candidates (`K` ids).** Bullets in known-issues and ADR documents, and code comments with words like `deliberate`, `best-effort`, `trade-off` or `fail-open`. A confirmed kept entry covers the code near it; a finding there is refused unless it names the entry and says why it does not apply.
- **Profile.** `.plumb.md` at the repo root, if present: scale, tenancy, a gateway that enforces limits or auth, the style guide, the consumers. See [references/profile-template.md](../references/profile-template.md).

Files over 512 KB, and files past the first 20,000, are not read. `start` says how many, and the report names them.

`--diff <base>` limits the review to files changed since that ref, including new files git does not track yet. git (2.31 or later) runs with the repository's hooks, filters, file-system monitor, external diff programs and every network transport switched off, because a repository's own config can name a program to run.

## 2. Leads

Leads (`L` ids) are places worth reading, not findings. They come from two sources:

- **Line rules** in [rules/leads.json](../rules/leads.json). Each names a check, a pattern, and conditions that cut false positives: a window of lines that must or must not contain something (`lacks`, `unlessBefore`, `requireBefore`), the enclosing function's name, whether a table was created in the same migration. The four fixtures, written without the planted defects, raise zero leads; see [Evaluation](#evaluation). A rule reads one line at a time and only its first 1,000 characters, so a crafted or generated file cannot stall a review. Files with longer lines are named in the start summary and the report.
- **The guard matrix.** In the first step the model names the repository's guard identifiers (`requireAuth`, `withOrg`, `verifySignature`). The engine builds a table of which entry carries which guard and raises a lead for each entry that lacks a guard carried by at least 60% of its route group or 80% of the API. Webhooks and public-by-nature paths (login, password reset, health) are never outliers.

Every lead must be answered: confirmed with a finding, or rejected with a reason of at least 15 characters. A step does not advance while a lead is pending. Rejected leads are listed in the report so a reader can disagree.

## 3. Measured results

Tools that are installed run during `start`, and their results enter as `M` ids that need no model judgment: `gitleaks` for committed secrets (reported as type, location and last four characters) and, with `--network`, `osv-scanner` for dependency advisories. With `--live http://127.0.0.1:PORT`, plumb also probes the running service: an unknown route, guarded routes called without credentials, a huge `limit`, the wrong method, and with `--allow-writes` malformed and mistyped bodies. A probe that shows a defect writes a `.hurl` file to `.plumb/proofs/` that reproduces it.

## 4. Seven steps

The model gets one step at a time, each as a packet: the entries and code locations that matter for the step, the leads, the measured results, and the checks that apply to this repository's targets. The steps are `surface`, `contract`, `access`, `data`, `effects`, `failure` and `redteam`. The model answers with JSON; the engine validates every part of it and either refuses with an exact reason or moves on.

A finding must give:

- a check id from the [catalogue](checks.md) (close misses get a "did you mean");
- `where`: a `path:line` in the repository, and a quote that appears within three lines of it;
- a scenario of at least 30 characters for a Major or Blocker: who does what, and what breaks;
- a proof type, with what that proof needs (below).

Hedged or generic wording ("could potentially", "best practices") is refused. Findings that share a root cause and give the same `cause` merge into one row with several locations.

## Grading

Each finding has an impact (Blocker, Major, Minor, Polish), a basis and a proof. The model proposes the impact; the engine lowers it past three caps and records each cap in the report:

1. **The check's maximum.** Each check line declares the highest impact it allows.
2. **The basis.** The basis comes from the check, never from the model: Spec (an RFC), Platform (the runtime's own docs), Security (OWASP and similar), Research, House (a convention plumb holds without a standard behind it), Guide (a vendor style guide), Draft (an Internet-Draft), Taste. House caps at Major, Guide and Taste at Minor, Draft at Polish.
3. **The proof.**
   - `Traced` gives the path hop by hop from entry point to sink. Two or more hops can reach Blocker; one hop caps at Major.
   - `Pattern` is a matching site without a traced path. Caps at Major.
   - `Absent` is a control that should exist and does not. It must list at least two terms searched for; the engine greps for each, outside test directories, and refuses the finding if any is found. Caps at Major.
   - `Proven` cites a measured result (`M3`) or a reproduction. No cap beyond the check's.

After `redteam`, `plumb review verify` hands each Blocker and Major back for a second, skeptical read, ideally by a fresh subagent. The verdict is `confirmed`, `refuted` or `unsure`, with what the reader looked at. A refutation must also cite the defence it found, as `where` and `quote`, which the engine checks like a finding's quote: refuting needs a mitigation the reader located, not a doubt. A refuted finding leaves the table and is listed with the reason; a Blocker or Major that is unsure or has no verdict is listed under Unverified.

## 5. Report

`plumb review report` writes `.plumb/report.md` and `.plumb/report.json` (and `report.sarif` with `--sarif`):

- the findings table, ordered by impact, with basis, proof and location;
- missing controls (the `Absent` findings) in their own section;
- trust boundaries, open questions and assumptions from `redteam`;
- kept-on-purpose entries and rejected leads;
- a coverage table listing every entry point and which steps read it;
- checks cleared, checks not checked and why, the tool ledger, the live-probe ledger;
- **For the owner:** checks marked `[owner]` (spend alerts and caps, a one-step rollback, a timed restore drill, multi-factor login on every account that can change production, key-only SSH, SPF, DKIM and DMARC for the sending domain) that no repository can answer, with the hosts and paid providers plumb found in the dependencies and config. They are never listed as not checked. A review clears one when the profile records it.

Finding ids are stable across runs: a hash of the check and the quoted line, or of the check and cause. `--baseline old/report.json` marks each finding new, still open or fixed; a baseline finding this run did not report counts as fixed only if the code around it changed (each location stores a hash of the quoted statement and three lines either side), and otherwise is listed as not found again so a missed finding does not read as a fix, and `--fail-on new|Blocker|Major|Minor` exits 1 for CI. SARIF results carry `partialFingerprints` so GitHub code scanning tracks them across commits.

## Evaluation

The lead rules are tested by mutation. `evals/operators/` holds exact-text edits that plant a known defect into one of four fixtures (`test/fixtures/ledger`, Node HTTP and SQLite; `test/fixtures/kiosk`, Workers, D1 and Durable Objects; `test/fixtures/studio`, Next.js, Supabase, Stripe and Anthropic with a Vercel cron; `test/fixtures/depot`, FastAPI and a Go proxy with Compose, Terraform and GitHub Actions). `npm run eval:mutation` applies each operator to a fresh copy and checks that a lead for the expected rule lands at the planted line, and that the unmutated fixtures raise none. Zero leads on a fixture does not mean it is free of defects: model reviews have found real ones the rules do not cover (see the results). The operator files are pinned by SHA-256 in `evals/operators.sha256`, so an operator cannot be quietly edited to suit a rule.

Model-in-the-loop results are in [evals/results/](../evals/results/).
