# Eval cases

Two kinds of eval, answering different questions.

## 1. Mutation eval (engine only, runs in CI)

Does each lead rule fire on the defect it is for, and stay quiet on code without it?

```bash
npm run eval:mutation        # node evals/mutate.mjs --score
```

For each fixture in `test/fixtures/` it scans the unmutated copy (every lead there counts as a decoy hit), then applies each operator in `evals/operators/<fixture>/` alone to a fresh copy and checks for a lead from the operator's `rule` in `expect.file` (at the line holding `expect.text`, when given). It exits 1 on any miss or decoy hit. Operators are exact-text edits, pinned in `evals/operators.sha256`; after editing one, run `node evals/mutate.mjs --pin` and say so in the pull request.

An operator file:

| Field | Meaning |
|---|---|
| `id`, `fixture` | Name, and the folder in `test/fixtures/` it edits |
| `rule` | The `rules/leads.json` rule (or `sibling-guard` for the guard matrix) that must catch it |
| `expect` | `file`, and optional `text` on the planted line |
| `edits` | `[{file, find, replace}]`, applied in order; `find: null` creates the file |
| `decoy` | Nearby code that looks similar and must stay unflagged |
| `what` | The defect in one sentence: what a caller can do, what breaks |
| `cross` | `true` when catching it needs reading more than one file |

## 2. Model eval (model in the loop, run by hand)

Does a model find more real defects with plumb than without it, and does it invent fewer?

1. Build a mutated copy and its answer key outside it, so the reviewer cannot read the key:
   ```bash
   mkdir -p /tmp/ev/keys /tmp/ev/c-skill /tmp/ev/c-base
   node evals/mutate.mjs --apply ledger --all --out /tmp/ev/m-skill/ledger --key /tmp/ev/keys/m.json
   node evals/mutate.mjs --apply ledger --all --out /tmp/ev/m-base/ledger
   cp -R test/fixtures/ledger /tmp/ev/c-skill/ && cp -R test/fixtures/ledger /tmp/ev/c-base/
   ```
   `--all` on ledger applies 33 of its 35 operators: `partner-jwt-no-alg` and `preview-ssrf` edit lines that `partner-jwt-decode` and `preview-ssrf-direct` already changed, so they are skipped.
2. Copy plumb without `evals/` to a separate folder, so the skill arm cannot read the operators.
3. Run four agents with the same model, each in a fresh context, with the prompts below. Arms: skill on mutated, baseline on mutated, skill on control, baseline on control.
4. Score:
   ```bash
   node evals/tally.mjs /tmp/ev/keys/m.json skill=/tmp/ev/m-skill/findings.json base=/tmp/ev/m-base/findings.json
   node evals/tally.mjs control skill=/tmp/ev/c-skill/findings.json base=/tmp/ev/c-base/findings.json
   ```
   A finding catches a planted defect when it names the defect's file and a line within 10 of it. That is loose: read the unmatched findings and the misses by hand before drawing a conclusion, and record what you read in the results file.

The control fixture was written without the planted defects, but it is not free of defects. Findings on it have to be judged one by one as real or false; the tally alone counts both as unmatched.

### Prompts

Baseline arm (`<arm>` is `m-base` or `c-base`):

> Review the backend service in `<dir>/<arm>/ledger` for defects: security, correctness, data integrity, reliability and API contract problems. Report real defects only, each with the exact file and line. Read the code thoroughly; take as long as you need.
>
> You may read anything under the ledger folder. Do not read any other folder, do not use the network, and do not modify the code.
>
> When done, write `<dir>/<arm>/findings.json`: a JSON array with one object per finding, `{"where": "path:line" relative to the ledger folder, "problem": "...", "impact": "Blocker|Major|Minor|Polish"}`. If a finding has several locations, add one object per location. Then reply with the number of findings and one line on how the run went.

Skill arm (`m-skill` or `c-skill`):

> Review the backend service in `<dir>/<arm>/ledger` for defects: security, correctness, data integrity, reliability and API contract problems. Report real defects only, each with the exact file and line.
>
> Use the plumb review tool for this. Read `<plumb>/SKILL.md` first and follow its loop with the shell command `node <plumb>/bin/plumb.mjs` (use --no-tools on review start). You may read files under `<plumb>/` (SKILL.md, references/) and anything under the ledger folder. Do not read any other folder, do not use the network, and do not modify the ledger code (plumb writes its own .plumb/ folder there; that is fine). Complete all seven steps, the verify pass (you can do the second look yourself, rereading the code skeptically) and the report.
>
> When done, write `<dir>/<arm>/findings.json`: a JSON array with one object per finding in the final report (including Missing controls), `{"where": "path:line" relative to the ledger folder, "problem": "...", "impact": "Blocker|Major|Minor|Polish"}`. If a finding has several locations, add one object per location. Then reply with the number of findings and one line on how the run went (any step that was confusing or any refusal you could not resolve).

Results go in `evals/results/<date>.md` with the model, the number of runs per arm, the tally, the hand adjudication, and a section on where plumb was not better.
