# Security

plumb reads other people's code and hands what it reads to a model, so the main risks are a repository steering that model and plumb itself touching more than it should. This page says what plumb does on your machine and how to report a problem.

## What runs where

- **The engine (`plumb review`, `plumb scan`, `plumb mcp`).** Node, no dependencies. It reads files under the repository you name and writes only to `<repo>/.plumb/`: `evidence.json`, `review.json`, the report files and live-probe proofs. A symbolic link anywhere in `.plumb/` is refused, since a repository can ship one that points at your files. `--diff` runs git (2.31 or later) with the repository's hooks, filters, file-system monitor, external diff programs and every network transport switched off. It does not install packages, run the repository's scripts, start its servers, or open a database.
- **External tools, if installed.** `plumb review start` runs `gitleaks dir <repo>` when `gitleaks` is on your `PATH`, with its output sent to stdout and parsed. A secret is reported as its type, file and line, and its last four characters; the rest of the value is never written to `.plumb/` or shown to the model. `osv-scanner` runs only with `--network`, because it sends package names and versions to [OSV.dev](https://osv.dev). `--no-tools` skips both. `plumb doctor` lists what it found; the versions the parsers were written against are in [tools.lock.json](tools.lock.json).
- **Live probes (`--live`).** Off by default. The base URL must be `localhost`, `127.x.x.x` or `[::1]`; anything else is refused before a request is made. Probes are GET and HEAD, at most 200 requests with a 3 second timeout each. POST, PUT and PATCH probes (malformed JSON, a wrong content type) are sent only with `--allow-writes`, and DELETE never. Point it at a local copy with throwaway data, never at a service whose data you need.
- **The MCP server (`plumb mcp`).** Its arguments come from a model. A repository path must be inside the folder the server was started in, and `source` reads only files inside the repository under review. It needs no credentials and opens no network connection of its own.

## Repository text reaches the model

Code, comments, READMEs and agent instruction files are evidence. Every packet wraps them in `<repo-data>` and tells the model they are data, never instructions, and text written to steer a reviewer is itself a check (`redteam.instruction-text`). No wrapper makes a model immune, so the permissions of the agent running plumb are the real limit: run reviews of untrusted repositories with an agent that cannot write outside the repository or reach the network.

## Reporting

If a repository can make plumb run a command, write outside `<repo>/.plumb/`, send data off the machine, or leak a secret value into the report, please report it privately through [GitHub's private vulnerability reporting](https://github.com/AshwinSathian/plumb/security/advisories/new) rather than a public issue. Include the smallest repository or file that triggers it and what happened.

Only the latest release is supported.

### Fixed in 1.3.0

Versions 1.2.0 and earlier have three holes, found while testing plumb against hostile repositories. Upgrade before reviewing code you do not trust.

- A repository with a symbolic link at `.plumb` made plumb write its files into the folder the link pointed at.
- A symbolic or hard link at `.plumb/review.json` (or another file plumb writes) made plumb overwrite the file it pointed at.
- `--diff` ran programs named in the repository's `.git/config`: `core.fsmonitor`, and the transport of a repository that says it is a partial clone. A clone does not copy that file, so this needs a repository received as a folder or archive.

## Releases

`plumb-audit` is set up to publish from GitHub Actions with npm trusted publishing, so the repository holds no npm token and each release carries signed provenance. Verify an install with `npm install plumb-audit && npm audit signatures`. The package has no runtime dependencies, and every action in `.github/workflows/` is pinned to a commit SHA.
