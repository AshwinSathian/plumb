# Contributing to plumb

Most useful contributions start as an issue:

- **A wrong lead or inflated finding.** plumb flagged code that is fine, missed a defect a lead rule should catch, or called a Minor a Blocker. Use the [wrong finding form](https://github.com/AshwinSathian/plumb/issues/new?template=wrong-finding.yml) with a minimal snippet.
- **An outdated rule.** A check or reference says something its cited source (an RFC, OWASP, vendor docs, a paper) no longer says. Use the [outdated rule form](https://github.com/AshwinSathian/plumb/issues/new?template=outdated-rule.yml) with a link to the current page.

Questions go to [Discussions](https://github.com/AshwinSathian/plumb/discussions). Security problems go through [private vulnerability reporting](https://github.com/AshwinSathian/plumb/security/advisories/new), as described in [SECURITY.md](SECURITY.md).

## What plumb won't take

- A runtime dependency. The engine is plain Node so that `npx plumb-audit` runs nothing it did not ship. External scanners are adapters that run only when the user has installed them.
- Anything that executes the repository under review: installing its packages, running its scripts or tests, starting its server. Live probes go to a service the user started, on loopback.
- A check without a source. Every line in `references/checks/` cites a section that carries a `Verified: <date> <url>` line, and `npm run check:sources` fails otherwise.
- Style preferences presented as defects. Verbs against nouns, URL against header versioning, which error schema: the API choosing a convention is not a finding, the API disagreeing with itself is.

## Setting up

Node 22 or later. There is nothing to install.

```bash
git clone https://github.com/AshwinSathian/plumb.git
cd plumb
npm test
npm run eval:mutation
npm run check:sources
```

`npm test` runs the catalogue parser, the scanner, the finding validator, the step loop, the MCP server, the tool adapters (against recorded output in `test/fixtures/tool-output/`), live probes against `test/fixtures/livesvc/`, and the mutation eval. To try your copy as a skill in Claude Code, run `claude --plugin-dir /path/to/plumb`. To try the loop without an agent, run `node bin/plumb.mjs review start test/fixtures/ledger` and follow what it prints.

## Changing a check or reference

The checks are one line each in `references/checks/<step>.md`: id, targets, highest impact, basis, evidence needed, rule, `Breaks:`, optional `Except:` and `Source:`. Models read those lines whole, so keep them short and decidable from the code. The source sections in `references/<step>.md` paraphrase their source and carry the date and URL you checked it on.

After editing, run `npm run check:sources` and `node tools/gen-checks.mjs` (CI fails if `docs/checks.md` is stale).

## Changing a lead rule

Lead rules live in `rules/leads.json`. Four fixtures keep them honest: `test/fixtures/ledger` (Node HTTP + SQLite), `test/fixtures/kiosk` (Workers + D1 + Durable Objects), `test/fixtures/studio` (Next.js + Supabase + Stripe + Anthropic) and `test/fixtures/depot` (FastAPI + Go, Docker Compose, Terraform, GitHub Actions) are written to be clean, and must raise zero leads. Each rule has at least one operator in `evals/operators/<fixture>/` that plants the defect with an exact-text edit; the rule must catch it.

1. Add or change the rule.
2. Add an operator for it (see the existing files for the shape) and run `node evals/mutate.mjs --pin`.
3. `npm run eval:mutation` must report every operator caught and `decoys hit: 0`.

A rule that only passes because an operator was rewritten to fit it is not done; say so in the pull request.

## Pull requests

- Branch from `main`; the Test check has to pass.
- Commit messages follow `type: summary` (`fix:`, `feat:`, `docs:`, `chore:`) with a body that says why.
- Add a line to [CHANGELOG.md](CHANGELOG.md) for anything a user would notice.
- A release needs the same version in `package.json`, `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json`; `npm test` fails if they differ.

By contributing you agree that your work is released under the [MIT license](LICENSE) and that you will follow the [Code of Conduct](CODE_OF_CONDUCT.md).
