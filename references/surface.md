# API surface

Which routes an API exposes, and how forgotten, environment-gated or debug routes become an attack surface.

## Inventory

Every mounted route should appear in the API's documentation or route list. OWASP API9:2023 Improper Inventory Management says attackers get in through old API versions or endpoints "left running unpatched and using weaker security requirements". It names a "documentation blindspot": missing or outdated documentation, no retirement plan for each version, and an outdated host inventory. Its prevention list says to document all endpoints with their parameters, requests and responses, and to build that documentation automatically in CI/CD.

In code: `app.use('/v1', legacyRouter)` still mounted next to `/v2`, or a route registered in code that the OpenAPI file never mentions.

Not a defect when: the route is internal-only by network policy and listed in an internal inventory, or it is a health check the docs exclude on purpose.

Verified: 2026-12-20 https://owasp.org/API-Security/editions/2023/en/0xa9-improper-inventory-management/

## Environment gates

A route whose only protection is an environment check is unprotected whenever that flag is wrong in production. An unset `NODE_ENV` or a leftover `DEBUG=true` is enough. Access control has to deny by default. OWASP API5:2023 Broken Function Level Authorization says enforcement "should deny all access by default, requiring explicit grants to specific roles for access to every function". The OWASP Authorization cheat sheet asks for a "deny-by-default" mentality and says to prefer explicit configuration over framework defaults.

In code: `if (process.env.NODE_ENV !== 'production') app.use('/admin', adminRouter)` with no auth middleware on `adminRouter`. In Python, `if settings.DEBUG: urlpatterns += [...]` exposing data views.

Not a defect when: the gated route also requires authentication and a role check, so the flag only hides it.

Verified: 2026-12-20 https://owasp.org/API-Security/editions/2023/en/0xa5-broken-function-level-authorization/
Verified: 2026-12-20 https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html

## Debug routes

API docs UIs, admin panels, metrics, Spring actuator endpoints and debug routes reachable in production give attackers a map and sometimes control. OWASP API8:2023 Security Misconfiguration lists "Unnecessary features are enabled" and error messages that expose stack traces. It calls for a repeatable hardening process and automated checks of configuration in every environment. OWASP API9:2023 adds that API documentation should be available only to those authorized to use the API.

In code: `app.use('/docs', swaggerUi.serve)`, `/metrics` or `/debug/pprof` mounted on the public listener without auth, or `management.endpoints.web.exposure.include=*`.

Not a defect when: the API is public and its docs are meant to be public, or the route binds to an internal port or sits behind authentication.

Verified: 2026-12-20 https://owasp.org/API-Security/editions/2023/en/0xa8-security-misconfiguration/
Verified: 2026-12-20 https://owasp.org/API-Security/editions/2023/en/0xa9-improper-inventory-management/

## Dependencies

OWASP Top 10:2025 lists A03:2025 Software Supply Chain Failures; the category "has grown in scope to include all supply chain failures, not just ones involving known vulnerabilities", and descends from the 2013 entry "A9 – Using Components with Known Vulnerabilities". plumb does not judge this itself: it runs OSV-Scanner, which "provides an officially supported frontend to the OSV database", over the repo's lockfiles, and reports each advisory group as a measured finding. Calling the OSV.dev API sends package names and versions off the machine, so plumb runs it only with `--network`; without that flag the check is listed under Coverage as not run. OSV-Scanner's `--offline` mode checks against a local database and does "not download or update the local database, nor ... send any project or dependency information anywhere".

Verified: 2026-12-20 https://top10.owasp.org/2025/A03_2025-Software_Supply_Chain_Failures/
Verified: 2026-12-20 https://google.github.io/osv-scanner/
Verified: 2026-12-20 https://google.github.io/osv-scanner/usage/offline-mode/

## Production data

A deploy path should never be able to destroy production data. Prisma says "migrate dev is a development command and should never be used in a production environment"; `migrate reset` "Drops the database/schema if possible", and production applies migrations with `migrate deploy`. Drizzle's `push --force` will "auto-accept all data-loss statements" (Drizzle otherwise endorses `push` in production, so plain `push` is not a finding). The Supabase CLI says `db reset --remote` "is destructive: it erases all data in the linked remote database. Only run it against throwaway dev or staging projects". CLI v3 renamed `--linked` and `--db-url` to `--remote`; the old flags still work.

In code: `"build": "prisma migrate reset --force && next build"`, `npx prisma db push --accept-data-loss` in a workflow, `drizzle-kit push --force` in a Dockerfile, `supabase db reset --linked` in CI, `DISABLE_DATABASE_ENVIRONMENT_CHECK=1` in a deploy script.

Not a defect when: the job runs against a database created for the job (a test container, a preview branch) and the configuration shows it. A `db:reset` script a developer runs by hand against the local stack is not a deploy path.

Verified: 2026-12-20 https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/development-and-production
Verified: 2026-12-20 https://orm.drizzle.team/docs/drizzle-kit-push
Verified: 2026-12-20 https://supabase.com/docs/guides/local-development/cli-workflows

## Spend limits

OWASP API4:2023 lists "Third-party service providers' spending limit" among the limits an API must set, and says to "Configure spending limits for all service providers/API integrations. When setting spending limits is not possible, billing alerts should be configured". OWASP LLM10:2025 names Denial of Wallet: "attackers exploit the cost-per-use model of cloud-based AI services". A budget is not a cap: Vercel says "Setting a budget does not stop usage on its own" until you turn on pausing production deployments, and AWS Budgets notifications can arrive after the spend. Anthropic lets an organisation "set your own spend limit below your tier's cap".

This is a setting in each provider's console, not in the repo. plumb lists the providers it found (from dependencies and config files) so the owner can open each one.

Not a defect when: the provider has no billing exposure (a fixed-price plan) or the profile records the alert and the cap.

Verified: 2026-12-20 https://api-security.owasp.org/editions/2023/en/0xa4-unrestricted-resource-consumption/
Verified: 2026-12-20 https://genai.owasp.org/llmrisk/llm102025-unbounded-consumption/
Verified: 2026-12-20 https://vercel.com/docs/spend-management
Verified: 2026-12-20 https://platform.claude.com/docs/en/api/rate-limits

## Rollback

A rollback puts the previous build back live; it does not undo what that deploy changed outside the code. Vercel's Instant Rollback "won't update environment variables if you change them in the project settings", and its checklist reminds you of "the changing behavior of external APIs, databases, and CMSes". Cloudflare says "Resources connected to your Worker will not be changed during a rollback", and blocks a rollback when a bound resource no longer exists. So the code being rolled back to must still work against the schema the bad deploy left behind, which is what `data.migration-expand-contract` checks in the repo.

This is a platform setting and a habit, not code. Ask the owner whether they know where the rollback is and have used it.

Not a defect when: the profile records the rollback path and the last time it was exercised.

Verified: 2026-12-20 https://vercel.com/docs/instant-rollback
Verified: 2026-12-20 https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/

## Reachable data stores

OWASP's Database Security cheat sheet asks for "Restricting access to the network port to specific hosts with firewall rules", or binding the database to localhost. Containers make this easy to get wrong. Docker says "Publishing container ports is insecure by default. Meaning, when you publish a container's ports it becomes available not only to the Docker host, but to the outside world as well", and that traffic to a published port "gets diverted before it goes through the ufw firewall settings", so a host firewall that looks closed is not. AWS Security Hub control EC2.19 says security groups should not allow unrestricted access to high-risk ports, and EC2.13 covers port 22.

In code: `ports: ["5432:5432"]` under a `postgres` service, `cidr_blocks = ["0.0.0.0/0"]` on port 5432, 6379 or 22, `publicly_accessible = true`, `host all all 0.0.0.0/0 md5`.

Not a defect when: the mapping is `127.0.0.1:5432:5432`, or the port is only under `expose:`. Services on one Compose network reach each other with no published port.

Verified: 2026-12-28 https://cheatsheetseries.owasp.org/cheatsheets/Database_Security_Cheat_Sheet.html
Verified: 2026-12-28 https://docs.docker.com/engine/network/port-publishing/
Verified: 2026-12-28 https://docs.docker.com/engine/network/packet-filtering-firewalls/
Verified: 2026-12-28 https://docs.aws.amazon.com/securityhub/latest/userguide/ec2-controls.html

## Debug mode

Django: "You must never enable debug in production." Flask: "Do not run the development server, or enable the built-in debugger, in a production environment. The debugger allows executing arbitrary Python code from the browser." The flag has to default to off, because the usual failure is a variable nobody set on the server.

In code: `app.run(debug=True)`, `DEBUG = True` in the settings module production loads, `FastAPI(debug=True)`, `DEBUG = os.environ.get("DEBUG", True)`.

Not a defect when: the line is in a development-only settings file, or under `if __name__ == "__main__"` in a service that a production server imports and never runs directly.

Verified: 2026-12-28 https://docs.djangoproject.com/en/stable/howto/deployment/checklist/
Verified: 2026-12-28 https://flask.palletsprojects.com/en/stable/debugging/

## Served files

A static file handler serves whatever is under its root. Pointed at the project folder, that includes `.git`, `package.json`, a SQLite file and the source. Express's `serve-static` pretends dotfiles do not exist by default (`dotfiles`: "The default value is 'ignore'"), so `.env` is hidden until someone sets `allow`, while files without a leading dot are not protected at all. The OWASP Database Security cheat sheet asks that the file holding database credentials "Is outside of the web root".

In code: `express.static('.')`, `express.static(__dirname)`, `StaticFiles(directory=".")`, `http.FileServer(http.Dir("."))`, `dotfiles: 'allow'`, an nginx `root` at the repository.

Not a defect when: the root is `public/`, `dist/` or another build output, and secrets are not copied into it.

Verified: 2026-12-28 https://expressjs.com/en/resources/middleware/serve-static.html
Verified: 2026-12-28 https://cheatsheetseries.owasp.org/cheatsheets/Database_Security_Cheat_Sheet.html

## Browser headers

OWASP's Clickjacking cheat sheet: the `frame-ancestors` directive says "whether or not a browser should be allowed to render a page in a `<frame>` or `<iframe>`". It replaces `X-Frame-Options` in browsers that support it. The HTTP Headers cheat sheet adds `X-Content-Type-Options: nosniff`, so an uploaded file is not run as a script, and `Strict-Transport-Security`, which "instructs browsers to only access the website using HTTPS". API8:2023 lists missing security headers under misconfiguration. The search terms for an `Absent` finding are `frame-ancestors`, `X-Frame-Options`, `helmet`, `secure-headers`, and the host's own header config (`vercel.json`, `_headers`, `next.config`).

In code: an app with a session cookie and rendered pages, and none of those terms anywhere in the repo; `helmet({ frameguard: false })`.

Not a defect when: the product is meant to be embedded and lists who may embed it in `frame-ancestors`.

Verified: 2026-12-28 https://cheatsheetseries.owasp.org/cheatsheets/Clickjacking_Defense_Cheat_Sheet.html
Verified: 2026-12-28 https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html
Verified: 2026-12-28 https://owasp.org/API-Security/editions/2023/en/0xa8-security-misconfiguration/

## Container user

Docker's build guide: "If a service can run without privileges, use USER to change to a non-root user." OWASP's Docker cheat sheet calls an unprivileged user "the best way to prevent privilege escalation attacks", because containers share the host's kernel. Only the last stage counts: a `USER` line in a build stage does not carry over.

In code: a Dockerfile whose last stage has `CMD` or `ENTRYPOINT` and no `USER`, or `USER root` just before it.

Not a defect when: the base image name says `nonroot`, `rootless` or `unprivileged`, or the Kubernetes manifest sets `runAsUser` or `runAsNonRoot`.

Verified: 2026-12-28 https://docs.docker.com/build/building/best-practices/
Verified: 2026-12-28 https://cheatsheetseries.owasp.org/cheatsheets/Docker_Security_Cheat_Sheet.html

## Untrusted code in CI

GitHub Security Lab: "Combining pull_request_target workflow trigger with an explicit checkout of an untrusted PR is a dangerous practice that may lead to repository compromise." GitHub's secure-use page says workflows with that trigger or `workflow_run` "must not explicitly check out untrusted code", and that for scripts "the preferred approach to handling untrusted input is to set the value of the expression to an intermediate environment variable".

Both mistakes have shipped malware. In August 2025 a pull request with shell commands in its title ran inside Nx's workflow, and the attackers published malicious npm versions. In November 2025 PostHog's `pull_request_target` workflow checked out and ran a script from the pull request; their account says the trigger "only ensures the *workflow* is being run as defined in the PR target, not the code being run".

In code: `on: pull_request_target` with `ref: ${{ github.event.pull_request.head.sha }}`; `run: echo "${{ github.event.issue.title }}"`.

Not a defect when: the checkout is of the base branch, or the workflow only labels and comments through the API with the value in `env:`.

Verified: 2026-12-28 https://docs.github.com/en/actions/reference/security/secure-use
Verified: 2026-12-28 https://securitylab.github.com/resources/github-actions-preventing-pwn-requests/
Verified: 2026-12-28 https://nx.dev/blog/s1ngularity-postmortem
Verified: 2026-12-28 https://posthog.com/handbook/company/post-mortems/2025-11-26-shai-hulud-attack

## Go server timeouts

The `net/http` documentation says of `ReadTimeout` and `WriteTimeout`: "A zero or negative value means there will be no timeout." Zero is the default, and `http.ListenAndServe` gives no way to set one. gosec has two rules for it: G112 (`ReadHeaderTimeout` not configured) and G114 (a `net/http` serve function that cannot set timeouts). Cloudflare's guide to Go on the open internet: "A connection that is stuck, not making progress or is maliciously stalling should not be allowed to consume" file descriptors.

In code: `http.ListenAndServe(":8080", mux)`; `&http.Server{Addr: addr, Handler: mux}`.

Not a defect when: the listener is a metrics or debug port on localhost, or a streaming endpoint sets its own deadlines with `http.ResponseController`.

Verified: 2026-12-28 https://pkg.go.dev/net/http
Verified: 2026-12-28 https://raw.githubusercontent.com/securego/gosec/master/RULES.md
Verified: 2026-12-28 https://blog.cloudflare.com/exposing-go-on-the-internet/

## Server login

Mozilla's OpenSSH guideline sets `PasswordAuthentication no` and warns that this alone "is not sufficient": with keyboard-interactive login on, PAM can still accept a password. `sshd -T | grep -iE 'passwordauth|kbdinteractive|permitroot'` on the server prints what is in force. Keep one session open while you change it.

In code: nothing in most repos. A `cloud-init` file with `ssh_pwauth: true` or an `sshd_config` with `PasswordAuthentication yes` is worth pointing out.

Not a defect when: the host has no SSH, or access goes through a session manager.

Verified: 2026-12-28 https://infosec.mozilla.org/guidelines/openssh

## Owner accounts

OWASP's Multifactor Authentication cheat sheet: "MFA is by far the best defense against the majority of password-related attacks, including brute-force, credential stuffing and password spraying", and it cites a Microsoft analysis that MFA would have stopped 99.9% of account compromises. CISA gives the same advice for every online service. The email account matters most, because it can reset the others. Prefer passkeys or hardware keys, which a fake login page cannot relay, and store the recovery codes offline.

In code: nothing. Ask the owner to open each account's security page.

Not a defect when: there is no such account.

Verified: 2026-12-28 https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html
Verified: 2026-12-28 https://www.cisa.gov/MFA
