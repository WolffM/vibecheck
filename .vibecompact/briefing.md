# vibeCompact — agent briefing

Anchor: `00830c7583d9` (2026-12-06). Generated with the audit report; findings below are corroborated by ≥2 independent lanes unless marked otherwise.

## Ground rules

- Fixes need no ceremony: land a commit touching a flagged file and the next audit stamps it `fixed` automatically. Partial progress shows as **improving**.
- Findings you judge wrong get verdicts, not workarounds — the commands are attached to each finding. Verdicts are maintainer decisions; confirm with the human before filing one.
- Do not delete anything without resolving the pre-run verification section on its deletion package.

## Corroborated work items

None pass the ≥2-lane gate this run.

## Single-lane findings (one signal each — weigh accordingly)

Each has a full evidence package in `.vibecompact/findings/`.

- `scripts/vibecheck-analysis.ts` — size: 905 code lines (tier 1) → `.vibecompact/findings/scripts__vibecheck-analysis.ts.md`
- `src/core/run-analyze.ts` — consistency → `.vibecompact/findings/src__core__run-analyze.ts.md`
- `src/tools/autofix-runner.ts` — arrival → `.vibecompact/findings/src__tools__autofix-runner.ts.md`
- `src/utils/fix-templates.ts` — size: 535 code lines (tier 1) → `.vibecompact/findings/src__utils__fix-templates.ts.md`
- `src/tools/runners/rust.ts` — arrival → `.vibecompact/findings/src__tools__runners__rust.ts.md`
- `src/tools/runners/python.ts` — arrival → `.vibecompact/findings/src__tools__runners__python.ts.md`
- `src/tools/runners/java.ts` — arrival → `.vibecompact/findings/src__tools__runners__java.ts.md`
- `src/audit/publish/github-cli.ts` — arrival → `.vibecompact/findings/src__audit__publish__github-cli.ts.md`
- `bin/cli.js` — arrival → `.vibecompact/findings/bin__cli.js.md`
- `src/tools/runners/security.ts` — arrival → `.vibecompact/findings/src__tools__runners__security.ts.md`
- `src/audit/cli.ts` — arrival → `.vibecompact/findings/src__audit__cli.ts.md`
- `src/parsers/index.ts` — arrival → `.vibecompact/findings/src__parsers__index.ts.md`
- `src/tools/tool-runners.ts` — smells → `.vibecompact/findings/src__tools__tool-runners.ts.md`
- `src/core/repo-detect.ts` — smells → `.vibecompact/findings/src__core__repo-detect.ts.md`

## Deletion candidates (single-signal, verify before acting)

Below-gate but directly actionable once verified. Verification = repo-wide search for string references, dynamic imports, and runner configs.

- `src/core/run-analyze.ts` — orphaned — zero import fan-in, no declared entry point

## Machine data

Full lane entries, clone partners, scores, and ledger state: `.vibecompact/audit.json` on the data branch, `.vibecompact/out/audit.json` in a local run.
