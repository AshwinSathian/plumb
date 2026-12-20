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
