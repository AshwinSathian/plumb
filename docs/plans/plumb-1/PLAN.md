# plumb 1.0: evidence-graded API and backend audit

Status: built (1.0.0) · Tier: full · Baseline: none (new repo) · Updated: 2026-12-20
Now: S1–S10 and S12 done; S5 and S11 done in part (see Log). Next: npm trusted publisher, the held-out round, adapters for squawk, oasdiff and vacuum.

Read `RESEARCH.md` beside this file before any slice. It holds the grading model (§4), the engine evidence (§5), the check catalogue (§6), tools (§7), safeguards (§9), the eval design (§10) and the list of sources that must be fetched before they become rule text (§11). Read `~/Documents/Personal/loupe` for the engine this one is modelled on: `lib/checks.mjs`, `lib/findings.mjs`, `lib/review.mjs`, `lib/mcp.mjs`, `test/skill.test.mjs`, `docs/plans/loupe-3/PLAN.md`.

## Outcome

A Node CLI, MCP server and thin skill that audits an API or backend repo the way loupe audits a UI. The engine builds an inventory of entry points, guards and effects, hands the model one step at a time, validates every finding against the code, grades it by source authority and by proof, and writes a report with a separate section for controls it could not find.

Done when:
- `npm test` passes.
- `npm run eval:mutation` reports every `ledger` defect caught as a lead or measured finding and zero decoys hit (C12).
- `node bin/plumb.mjs review start test/fixtures/ledger` followed by seven `review step` calls and `review report` produces a report whose Coverage section lists every inventory entry (C5).
- `evals/results/<date>.md` exists with the pre-registered H1–H4 results from `RESEARCH.md` §10 and a "Not better" section (C13).
- `SKILL.md` is under 8,000 bytes (C10).

## Decisions

| Decision | Rejected | Reason: |
|---|---|---|
| One engine with three doors: CLI, MCP, thin `SKILL.md` | A prose skill with reference files | Reason: loupe 2.x was a prose procedure, needed 235k tokens of reading, and small models never finished. |
| The model cites a check id; the engine fills Basis and caps Impact | Asking the model to grade itself | Reason: every remaining loupe eval failure was a rule the model policed in itself. |
| Three axes: Basis, Proof, Impact (`RESEARCH.md` §4) | Loupe's two | Reason: a backend finding can be reproduced or traced; proof level is the main defence against the 86% false-positive rate Semgrep measured for bare prompts. |
| Source precedence: protocol and platform, then house convention, then ecosystem guide, then consensus | Enforcing one style guide | Reason: Google, Zalando, Azure and Stripe contradict each other on versioning, verbs, error shape and paging. |
| Internet-Drafts cap at Polish | Citing `Idempotency-Key` or `RateLimit` as requirements | Reason: both are still drafts and the rate-limit draft has changed shape across revisions. |
| `Absent` findings in their own report section | Dropping them, or mixing them with exploitable findings | Reason: agents omit rate limits and hardening, but the control may live at a gateway. |
| Inventory and guard matrix built by the engine; the model names guard identifiers | Leaving discovery to the model | Reason: three of the owner's five worst defects are one handler missing a guard its siblings carry. |
| One row per root cause, many locations | One row per site | Reason: loupe still lists duplicate rows as an open problem; six timeout sites are one finding. |
| Read `known-issues.md`, ADRs and comments into a `kept` ledger | Auditing code alone | Reason: every owner repo documents tradeoffs; ignoring them flags the best-considered code. |
| Line-pattern tables in JSON, stdlib Node | An AST dependency from day one | Reason: zero runtime dependencies; upgrade a pattern only when a fixture shows a miss. |
| External tools detected and invoked, never installed | Bundling or auto-installing | Reason: Trivy's release channel was compromised in March 2026; the skill must not fetch binaries. |
| No check without a mutation and a decoy | Shipping the whole catalogue | Reason: loupe's rule "no fixture, no detector". |
| Eval gate at S5 before the rest of the catalogue | Evaluating at the end | Reason: loupe's blind round showed no recall gain; find that out after three steps, not seven. |
| Owner-repo defects stay in gitignored `private/` | Using them as public fixtures | Reason: they are unfixed and some are exploitable. |
| Copy loupe's engine files and adapt | Extracting a shared package now | Reason: two consumers do not justify a refactor of loupe; extract when a third appears. |
| [one-way] Name `plumb`, npm package `plumb-audit` | `plumb` (taken on npm), `plumbline` (taken) | Reason: `plumb-audit` returned 404 on npm on 2026-12-20. Packages: none. |
| [one-way] Zero runtime npm dependencies, Node >= 22 | Playwright-style single dependency | Reason: nothing here needs a browser; `node:sqlite` serves the fixture. Packages: none. |
| [one-way] Public repo, MIT, published like loupe | Private | Reason: matches loupe; publishing waits for owner approval in S12. |

## Out of scope

- Applying fixes. The report offers them; editing is a separate request.
- Vulnerability hunting beyond the access checks. Anthropic's `claude-security` plugin covers that ground.
- Load and capacity testing, chaos testing, deterministic simulation.
- Infrastructure-as-code and Kubernetes review beyond the hadolint and zizmor adapters.
- Any probe of a non-loopback host. Any write to a database.
- Architecture opinion (layering, hexagonal, SOLID) except a breach of the repo's own stated rules.
- GraphQL and gRPC step packets. The `buf` and `graphql-inspector` adapters are listed as later work in `RESEARCH.md` §7.

## Questions

Answered by the owner's "proceed" on 2026-12-20, taking the plan's defaults:

1. Name `plumb`, npm package `plumb-audit`.
2. Public repo, MIT, npm publish through trusted publishing (needs the owner's npm login once).
3. Stacks as assumed, plus Python decorators.
4. Ship rule as proposed. Not yet applied: the held-out round has not been run.
5. `private/owner-repo-keys.md` stays a gitignored eval arm.

## Assumptions

- The loupe engine files can be adapted without changes to loupe.
- `claude plugin eval` exists with a no-plugin arm, as a research agent read from current docs; S5 confirms the minimum version before depending on it and falls back to loupe's subagent harness.
- Every tool fact in `RESEARCH.md` §7 marked from memory is checked against `--help` in S7.
- Sources marked [mem] or [U] in `RESEARCH.md` are fetched in the slice that writes their reference section.

## Slices

### S1: Check format, first catalogue step, lookup [done]
Goal: the check-line contract exists and is tested; `references/checks/effects.md` holds the P1 effects checks; each cites a reference section carrying a `Verified:` line; `plumb lookup` and `plumb brief` return them.
Touch: `package.json (new)`, `bin/plumb.mjs (new)`, `lib/checks.mjs (new)`, `references/checks/effects.md (new)`, `references/effects.md (new)`, `tools/check-sources.mjs (new)`, `test/checks.accept.test.mjs (new)`, `test/sources.accept.test.mjs (new)`
Checks: C1, C2
- Risk: a source cannot be fetched. Detect: `check-sources` fails. Fallback: drop the check; do not ship it unverified.

### S2: Fixture `ledger` and mutation operators [done]
Goal: a dependency-free service (`node:http`, `node:sqlite`, about 14 routes, an OpenAPI file, a Postgres migrations folder, a `known-issues.md`) with file-level operators for 16 defects and 8 decoys, sha256-pinned.
Touch: `test/fixtures/ledger/ (new)`, `evals/mutate.mjs (new)`, `evals/operators/ (new)`, `evals/operators.sha256 (new)`, `test/mutate.accept.test.mjs (new)`
Checks: C3
- Risk: a runtime flag leaks which variant is live. Detect: test greps the mutated tree for operator names. Fallback: operators replace whole files.

### S3: Engine core with `surface` and `effects` [done]
Goal: `review start` writes `.plumb/evidence.json` (inventory, effect list, documents, leads) and `review.json`; `review step` returns one packet; submitted findings are validated per `RESEARCH.md` §4.5; `review report` writes markdown and JSON.
Touch: `lib/review.mjs (new)`, `lib/inventory.mjs (new)`, `lib/scan.mjs (new)`, `lib/findings.mjs (new)`, `rules/entrypoints.json (new)`, `rules/effects.json (new)`, `references/checks/surface.md (new)`, `references/report-template.md (new)`, `test/review.accept.test.mjs (new)`, `test/findings.accept.test.mjs (new)`
Checks: C4, C5
- Risk: line patterns miss wrapped route registration. Detect: inventory count against the fixture's known route list. Fallback: the model adds entries in `surface`; the engine validates each `file:line`.

### S4: Guard matrix, `access` step, causes, kept ledger [done]
Goal: the model names guard identifiers in `surface`; the engine prints a matrix per route group and raises outliers as leads; findings sharing a `cause` merge into one row; a finding on a kept location is refused unless it names the entry.
Touch: `lib/guards.mjs (new)`, `lib/kept.mjs (new)`, `lib/findings.mjs (new)`, `references/checks/access.md (new)`, `references/access.md (new)`, `test/guards.accept.test.mjs (new)`, `test/kept.accept.test.mjs (new)`
Checks: C6, C7
- Risk: guards applied in middleware look absent per handler. Detect: decoy with a wrapper-applied guard. Fallback: resolve one level of wrapper and router-level `use(`.

### S5: Early eval gate [partial]
Goal: run the full-review case on mutated `ledger` and on its unmutated control, with and without the skill, three runs each; record H1–H4 in `evals/results/`. If H1 and H2 both fail, stop and write what the evidence lacked before any further slice.
Touch: `evals/cases.md (new)`, `evals/ledger-review/ (new)`, `evals/ledger-control/ (new)`, `evals/tally.mjs (new)`, `evals/results/ (new)`, `test/tally.accept.test.mjs (new)`
Checks: C8
- Risk: run-to-run variance hides the effect (loupe measured about 54% agreement). Detect: per-run spread in the results file. Fallback: union of three runs, then verify.

### S6: Remaining steps and the verification pass [done]
Goal: `contract`, `data`, `failure` and `redteam` packets with their P1 checks, references and operators; `review verify-finding` emits a fresh-context, read-only packet per Blocker and Major and records the verdict.
Touch: `references/checks/contract.md (new)`, `references/checks/data.md (new)`, `references/checks/failure.md (new)`, `references/checks/redteam.md (new)`, `references/contract.md (new)`, `references/data.md (new)`, `references/failure.md (new)`, `lib/verify.mjs (new)`, `rules/data.json (new)`, `rules/failure.json (new)`, `evals/operators/ (new)`, `test/steps.accept.test.mjs (new)`, `test/verify.accept.test.mjs (new)`
Checks: C9
- Risk: the catalogue grows past what fixtures cover. Detect: a test fails for any check id with no operator and decoy. Fallback: move the check to P2.

### S7: Tool adapters and `doctor` [done]
Goal: adapters for oasdiff, squawk, gitleaks, vacuum and osv-scanner map tool output to measured findings; `plumb doctor` lists present and missing tools with pinned version and sha256; missing tools appear under Coverage; secrets are redacted.
Touch: `lib/tools.mjs (new)`, `lib/adapters/ (new)`, `tools.lock.json (new)`, `test/fixtures/tool-output/ (new)`, `test/adapters.accept.test.mjs (new)`
Checks: C11
- Risk: a tool's JSON shape differs from memory. Detect: adapter tests run on recorded real output. Fallback: record output from the installed version; drop the adapter if the format is unstable.

### S8: MCP door, `SKILL.md`, plugin manifests, profile [done]
Goal: `plumb mcp` serves the review loop over stdio; `SKILL.md` holds only rules, ways to run, the loop and side effects; `.plumb.md` profile template with a capped question batch; plugin and marketplace manifests with synced versions.
Touch: `lib/mcp.mjs (new)`, `SKILL.md (new)`, `.claude-plugin/plugin.json (new)`, `.claude-plugin/marketplace.json (new)`, `references/profile-template.md (new)`, `test/skill.accept.test.mjs (new)`, `test/mcp.accept.test.mjs (new)`
Checks: C10
- Risk: the skill description breaks an installer. Detect: YAML parse test. Fallback: plain single-line description.

### S9: Stable ids, baseline, diff mode, SARIF [done]
Goal: finding ids hash check, cause and normalised snippet; `--baseline` and `--fail-on new` work; `review start --diff <base>` limits the inventory to changed entry points and runs oasdiff and squawk on the diff; `--sarif` output.
Touch: `lib/findings.mjs (new)`, `lib/review.mjs (new)`, `lib/sarif.mjs (new)`, `test/baseline.accept.test.mjs (new)`, `test/diff.accept.test.mjs (new)`
Checks: C14
- Risk: ids change when lines move. Detect: test shifts a file by ten lines. Fallback: hash the snippet without position.

### S10: Live mode [done]
Goal: `--live` accepts loopback addresses only, sends safe-method probes from `RESEARCH.md` §8, raises Proof to `Proven` on confirmed findings and writes a `.hurl` file per proof.
Touch: `lib/live.mjs (new)`, `test/live.accept.test.mjs (new)`
Checks: C15
- Risk: a probe changes state. Detect: test asserts no non-safe method is sent without `--allow-writes`. Fallback: remove the probe.

### S11: Full evaluation [partial]
Goal: mutation eval over the whole catalogue; cases for prompt injection, well-built control, kept-on-purpose and small-model completion; a held-out round with three sealed fixtures written by instances that never saw the catalogue; the private arm; a dated results file with a "Not better" section.
Touch: `evals/cases.md (new)`, `evals/heldout/ (new)`, `evals/keys.sha256 (new)`, `evals/tally.mjs (new)`, `evals/results/ (new)`, `test/eval-layout.accept.test.mjs (new)`
Checks: C12, C13
- Risk: the held-out round fails the ship rule. Detect: tally. Fallback: ship as 0.x with the failure stated in the changelog.

### S12: Release preparation [done]
Goal: README with commands a test verifies, CONTRIBUTING requiring eval cases for behaviour changes, CI, SHA-pinned actions, trusted publishing workflow. Publishing waits for the owner.
Touch: `README.md (new)`, `CONTRIBUTING.md (new)`, `CHANGELOG.md (new)`, `.github/workflows/ci.yml (new)`, `.github/workflows/publish.yml (new)`, `test/readme.accept.test.mjs (new)`
Checks: C16
- Risk: README drifts from the CLI. Detect: test runs each documented command with `--help`. Fallback: generate the command list.

## Log

- 2026-12-20: Plan and `RESEARCH.md` written unattended by Claude Fable 5.2 from one video, six research agents and a read-only audit of the owner's repos. Not reviewed by a human. Many sources are quoted from model memory; see `RESEARCH.md` §11.
- 2026-12-20: Built by Claude Opus 5.5. 76 checks, 40 mutation operators over `ledger` and `kiosk` (all caught, 0 decoys), every check source fetched and dated. Departures from the slices:
  - S5/S11: one model run per arm (Sonnet), not three; no held-out round and no private arm yet. Results in `evals/results/2026-12-20.md`: plumb 31/31 planted defects against 30/31 without it, at about 1.5x the tokens. Both arms found real defects in the unmutated fixture that no lead rule covers; the fixture was kept as evaluated.
  - S6: `lib/verify.mjs` and `rules/data.json`/`rules/failure.json` were folded into `lib/review.mjs` and `rules/leads.json`. Verdicts are confirmed, refuted or unsure.
  - S7: adapters for gitleaks 8.30.1 and osv-scanner 2.7.1 only. Fetching squawk, oasdiff and vacuum to record their output was blocked in the build session, so they are listed by `doctor` with no adapter, and `--diff` does not run them.
  - `plumb scan` was smoke-run on five owner repos; the known defects checked there still raised leads. Per-repo results are not recorded in this public file.
  - Follow-ups the eval showed: a check for code that fails at runtime (the model had to file those under `redteam`), lead rules for a negative page `limit` and for `CREATE INDEX CONCURRENTLY` inside a transactional migration.
