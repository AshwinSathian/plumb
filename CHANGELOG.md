# Changelog

All notable changes to plumb. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## 1.0.1 (2026-12-20)

- `plumb --version` prints the version instead of the help text.
- `--diff` refuses a base ref that git could read as an option, and step packets escape repo text that would close their `<repo-data>` wrapper.

## 1.0.0 (2026-12-20)

First release.

- Review loop over seven steps (`surface`, `contract`, `access`, `data`, `effects`, `failure`, `redteam`), driven from the CLI (`plumb review …`), an MCP server (`plumb mcp`) or the skill.
- Inventory of routes, webhooks, cron and queue consumers and Durable Objects for Express-style routers, NestJS, Next.js, Astro, SvelteKit, FastAPI and Flask, Go `net/http` and Cloudflare Workers, with each entry's effects.
- 76 checks, each citing a source section with a dated `Verified:` line. Basis comes from the check; grades are capped by the check, the basis and the proof (`Traced`, `Pattern`, `Absent`, `Proven`).
- Finding validation: quotes must match the cited line, `Absent` findings are refused when a searched term exists in the code, documented tradeoffs cover their code, hedged wording is refused.
- Lead rules in `rules/leads.json` and a guard matrix built from the guard names the model gives.
- Adapters for gitleaks 8.30 and osv-scanner 2.7 (network only with `--network`). squawk, oasdiff and vacuum are listed by `plumb doctor` but have no adapter yet.
- Live probes against a loopback service (`--live`), read-only unless `--allow-writes`, with `.hurl` reproductions.
- Second-look verification for Blockers and Majors, stable finding ids, `--baseline`, `--fail-on` and SARIF output.
- Mutation eval: 40 operators over two fixtures, pinned by SHA-256.
