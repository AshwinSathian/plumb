# plumb 1.3: launch hardening, injection, and plumb's own attack surface

Status: done 2026-12-28. Inputs: two short videos ("10 launch fixes" and "20 locks"), a research pass over primary sources, and an attack on plumb itself with hostile repositories.

## What the videos ask for, and where plumb stood

| # | Item | plumb 1.2 | 1.3 |
|---|---|---|---|
| A1 | Firewall; database not public | nothing | `surface.datastore-public`, 2 leads |
| A2 | SSH keys, no passwords | nothing | owner check `surface.ssh-keys-only` |
| A3 | Escape input (XSS) | nothing | `contract.html-escaped`, lead |
| A4 | CSRF token | half a line in `access.session-cookie-flags` | `access.csrf-defence`, lead |
| A5 | Transactions | `data.tx-multi-write` and leads | unchanged |
| A6 | N+1 queries | `data.n-plus-one`, lead | unchanged |
| A7 | Log rotation | nothing | `failure.log-growth`, 2 leads |
| A8 | Graceful shutdown | nothing | `failure.graceful-shutdown`, 2 leads |
| A9 | Retry with backoff | covered | unchanged |
| A10 | SPF, DKIM, DMARC | nothing | owner check `effects.email-authenticated` |
| B1 | End sessions on the server | nothing | `access.session-ended-on-server`, lead |
| B2 | Reset links expire and work once | nothing | `access.recovery-token-once`, lead |
| B3 | Same error for every failed login | nothing | `access.account-enumeration`, lead |
| B4 | Allow-list writable fields | `contract.mass-assign` | unchanged |
| B5 | Check the role | `access.function-guard` | unchanged |
| B6 | Verify tokens | JWT checks | unchanged |
| B7 | Debug mode off | nothing | `surface.debug-mode`, lead |
| B8 | Block `.env` and `.git` | nothing | `surface.files-served`, lead |
| B9 | Private storage, temporary links | nothing | `access.storage-private`, lead |
| B10 | Least-privilege database account | nothing | `data.app-role-limited`, lead |
| B11 | Block internal URLs | `access.ssrf-user-url` | unchanged |
| B12 | Safe file paths | nothing | `access.path-from-input`, lead |
| B13 | Trusted redirects | nothing | `access.redirect-allowlist`, lead |
| B14 | Security headers, no framing | nothing | `surface.browser-headers` |
| B15 | Hide secrets in logs | `failure.log-secrets-pii` | unchanged |
| B16 | Send less data | `contract.response-allowlist` | unchanged |
| B17 | Limit request size | `contract.input-bounded` | unchanged |
| B18 | Container not root | nothing | `surface.container-root`, lead |
| B19 | Limit the AI agent | nothing | `access.agent-tools-bounded`, lead |
| B20 | Two-factor on GitHub and cloud | nothing | owner check `surface.owner-mfa` |

Research added what the videos do not name: `data.sql-parameterised`, `access.input-executed`, `access.cors-credentials`, `access.secret-random`, `surface.ci-untrusted-code`, `surface.server-timeouts`, `effects.event-loop-blocked`.

## Decisions

| Decision | Rejected | Reason |
|---|---|---|
| Injection checks are in | Keeping the 1.0 position (plumb-1/RESEARCH.md §2.2: agent-written backends fail on absent controls, "not classic injection") | arXiv 2606.23130 audited 200 deployed AI-built apps: 199 of 1,186 vulnerabilities were injection, in 54% of the apps, second to broken access control. CWE-79 and CWE-89 are first and second in the 2025 Top 25. The new rules also found the known SQL injections in Juice Shop. |
| A fourth fixture, `depot` | More code in the other three | Python, Go, Compose, Terraform and Actions rules need clean decoys in those languages. |
| Match one line at a time, 1,000 characters | Rewriting eight slow patterns | A cap holds for the next rule too. The cost: a constant template spread over many lines cannot be seen as constant (one more false lead in 240 on uptime-kuma). |
| Blank git's program-running settings through the environment | Parsing the diff without git | git config has many keys that run programs. The list is in `lib/review.mjs`, with tests that plant eight. An independent review of the first version found the partial-clone fetch and the 70-character hang after the tests were green. |
| No lead for missing browser headers | A repo-level absence lead | Same as 1.2: a lead needs a line, and headers are often set at the host. |

## Not taken

- Secrets in old backups and "new code, updates, attacks" (the second video's closing point): a review is one moment. `--baseline` and `--fail-on new` in CI are the answer plumb has.
- A model eval of the new checks. It needs four agent runs per fixture and hand scoring; the README says it has not been done.
