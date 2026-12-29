---
paths:
  - "bin/**"
  - "lib/**"
  - "test/**"
  - "tools/**"
  - "evals/**"
  - "docs/**"
  - ".github/**"
  - "package.json"
  - "CHANGELOG.md"
  - "CONTRIBUTING.md"
---

# Changing plumb

For work on this repository. If plumb is only installed here as a skill, ignore this file.

## Checks

- Nothing to install. CI runs `npm test`, `npm run check:sources`, `npm run eval:mutation` and `node tools/gen-checks.mjs --check`; together they take seconds.
- One test file: `node --test test/findings.accept.test.mjs`; one test in it: add `--test-name-pattern="..."`.
- After editing `references/checks/`, run `node tools/gen-checks.mjs` to rewrite `docs/checks.md`. Don't edit that file by hand.
- After editing an operator, run `node evals/mutate.mjs --pin`. An operator rewritten so that a rule passes proves nothing; fix the rule.

## Traps

- `SKILL.md`, `references/` and `rules/leads.json` are the product: a user's model reads them. A test keeps `SKILL.md` under 8,000 bytes and its description within the 1,024 characters the Agent Skills spec allows.
- The four fixtures `ledger`, `kiosk`, `studio` and `depot` in `test/fixtures/` are clean on purpose, and a lead on one is a false positive in the rule. Don't add a defect or a hint to them.
- plumb must never run the repository it reviews (no install, scripts, tests or server) and takes no runtime dependency.
- Repository instructions live in this path-scoped file, not in a root `CLAUDE.md` or `AGENTS.md`. `SKILL.md` is at the root, so `npx skills add` copies the whole repository into the user's project, and a root file would load there each time their agent opened one of plumb's references.

## Shipping

Push, merge and release without asking. `main` takes direct pushes; for anything a user would notice, open a pull request and merge it once both Test checks are green.

To release, set the version in `package.json`, `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json`, and add it to `CHANGELOG.md`. Push the tag `vX.Y.Z`, then run `gh release create vX.Y.Z --verify-tag`: publishing the release is what publishes to npm. `publish.yml` refuses a tag that is not on `main` or does not match `package.json`, and tests before it publishes. A push to `main` only runs CI.
