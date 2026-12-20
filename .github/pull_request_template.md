## What changed and why

<!-- Link the issue if there is one: Fixes #123 -->

## How you checked it

- [ ] `npm test` passes
- [ ] `npm run eval:mutation` still reports every operator caught and 0 decoys hit
- [ ] Changed a check or reference: ran `npm run check:sources` and `node tools/gen-checks.mjs`
- [ ] Changed a lead rule: added or updated an operator in `evals/operators/` and re-pinned with `node evals/mutate.mjs --pin`
- [ ] Added a CHANGELOG entry, or this change isn't visible to users

<!-- Anything you couldn't verify: -->
