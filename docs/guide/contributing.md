# vibeCheck: contributing

## Running it locally

```bash
git clone https://github.com/WolffM/vibecheck.git
cd vibecheck
pnpm install
pnpm test
```

To see what a run would actually produce without touching GitHub, run the
local preview pipeline rather than the real action:

```bash
npx tsx tests/local-preview.ts
```

It runs the full analyze-mode pipeline against this repo's own
`test-fixtures/` (deliberately dirty files covering every tool vibeCheck
runs) and writes issue previews to `.vibecheck-test-output/issues/`, plus a
summary at `.vibecheck-test-output/issues-summary.md`. `AGENTS.md` calls out
one thing worth checking in the output: that a multi-location finding's
message states its locations as `Found X occurrences across Y files:` with
no separate `## Location` section, since the two would otherwise duplicate
each other.

To exercise the `vibecheck` CLI itself (what `bin/cli.js` wraps):

```bash
node bin/cli.js analyze --root . --skip-issues   # dry run, no issues filed
node bin/cli.js audit                             # the vibeCompact audit, writes .vibecheck/audit.md
node bin/cli.js detect .                          # just the language/tool detection
```

## Architecture

Analyze mode's data flow, stage to stage:

```mermaid
flowchart LR
    A[src/core: detect languages] --> B[src/tools: run language runners]
    B --> C[src/parsers: normalize to Finding]
    C --> D[src/scoring: severity and confidence]
    D --> E[src/output: SARIF and issue bodies]
    E --> F[src/github or src/ado: file or update]
```

```
action.yml            the GitHub Action itself: inputs, outputs, the steps for
                       analyze mode, audit mode and autofix PRs
bin/cli.js             the `vibecheck` CLI: analyze, audit, justify/wontfix/
                       noise/detector-gap, ledger, floors, triage, skill, detect
src/core/              repo/language detection, the analyze entry point, shared types
src/tools/             per-language runners (typescript.ts, python.ts, java.ts,
                       kotlin.ts, rust.ts, security.ts) and the autofix registry
src/parsers/           turns each tool's native output into vibeCheck's Finding shape
src/scoring/           severity/confidence thresholds, sort order
src/output/            SARIF and LLM-JSON builders, issue body formatting
src/github/            the GitHub issue client, workflow-file generator for the
                       one-click install page
src/ado/                the Azure DevOps delivery path: work-item CRUD, the
                       findings-to-work-items converter
src/audit/             vibeCompact: the six lanes (src/audit/lanes/), the
                       verdict ledger (ledger.ts), the activity gate (gate.ts),
                       data-branch and GitHub/local publish (publish/), the
                       CLI subcommands, the agent skill emitter
tests/                 vitest; tests/local-preview.ts (above), tests/golden/
                       for the audit report format
docs/                  install.html (the one-click install page), the
                       vibeCompact design notes
starter-workflow/      the canonical vibecompact.yml to copy into a caller repo
```

## Monorepo detection

`src/core/` treats a repo as a monorepo when it finds `pnpm-workspace.yaml`,
a `package.json` `workspaces` field, or `turbo.json`/`nx.json`/
`lerna.json`. Analysis still runs once, at the repo root, and covers every
package it finds underneath.

## Rate limiting and permissions

Issues created in one run are capped at `max_new_per_run`; API calls between
them carry small delays. A workflow should authenticate with the repo-scoped
`GITHUB_TOKEN`, not a personal access token, to stay inside GitHub's
per-repo API limits. A SARIF-upload permission error means the workflow is
missing `security-events: write` alongside `contents: read` and
`issues: write`.

## Tests and gates

```bash
pnpm run lint        # eslint src/ --max-warnings=0
pnpm run typecheck   # tsc --noEmit
pnpm test            # vitest run
```

`.github/workflows/ci.yml` runs all three (`pnpm install --frozen-lockfile`
first) on every push to `main` and every pull request. `pnpm test` also
writes `reports/vitest.json` (set in `vitest.config.ts`, gitignored), and a
`report-tests` step posts every test, red runs included, to the fleet test
store as suite `unit`. It is this repo's only fork-triggerable workflow, so
a pull request from an outside fork runs on a GitHub-hosted runner rather
than the self-hosted one. A fork's `package.json` scripts run as part of
`pnpm install`/`pnpm run`, and a self-hosted runner is a persistent
machine, not a disposable one.

`.github/workflows/workload-proof.yml` is dispatch-only: a real scan of this
repo, with no issues filed, on one runner the dispatcher names. It is the
job a self-hosted runner must finish to earn the `avx2` label that scans
route on, because knip's native parser (knip 6.50.0, pinned in
`package.json`) dies with "Illegal instruction" on a CPU without AVX2. Its
evidence line, `avx2 proof: knip reported N findings` with N
above zero, prints only after the scan finished (a crashed tool fails it
first) and knip's report reached the results.

The same scan is the proof for the `trunk-linters` label, which scans also
route on: a node earns it only while every Python venv in its trunk cache
executes. The workflow first
removes this repo's own `.trunk` config, so `trunk init` enables what it
does in a fleet repo without one, Python linters included. The evidence is
vibeCheck's own log line, `Trunk linters: N ran (...), 0 failed`, with
bandit among them.

## How it deploys

There is no server to deploy: vibeCheck ships as a GitHub Action that a
caller repo references by tag or branch (`uses: WolffM/vibecheck@main`, or
a pinned release such as `v1.1.1`). A push to `main` is immediately what
`@main` runs; cutting a tag (`v1.0.0`, `v1.1.0`, `v1.1.1` so far) gives a
caller a version that won't move under it. The CLI (`bin/cli.js`) is also
published as the `vibecheck` package for anyone who wants to run it outside
the Action.

## Trivia

`v1.0.0` was tagged on the project's first day, 2026-01-05 (`0cc5fcc`,
`git log -1 --format='%h %ad' v1.0.0`) — the same day as the initial
commit.
