# vibeCompact — agent briefing

Anchor: `c240ff18bf99` (2026-12-03). Generated with the audit report; findings below are corroborated by ≥2 independent lanes unless marked otherwise.

## Ground rules

- Fixes need no ceremony: land a commit touching a flagged file and the next audit stamps it `fixed` automatically. Partial progress shows as **improving**.
- Findings you judge wrong get verdicts, not workarounds — the commands are attached to each finding. Verdicts are maintainer decisions; confirm with the human before filing one.
- Do not delete anything without resolving the pre-run verification section on its deletion package.

## Corroborated work items

None pass the ≥2-lane gate this run.

## Single-lane findings (one signal each — weigh accordingly)

Each has a full evidence package in `.vibecompact/findings/`.

- `src/tools/autofix-runner.ts` — arrival → `.vibecompact/findings/src__tools__autofix-runner.ts.md`
- `src/scoring/autofix.ts` — deadcode: unconsumed exports: determineAutofixLevel → `.vibecompact/findings/src__scoring__autofix.ts.md`
- `src/scoring/index.ts` — deadcode: unconsumed exports: CONFIDENCE_ORDER, compareConfidence, compareSeverity +6 → `.vibecompact/findings/src__scoring__index.ts.md`
- `scripts/vibecheck-analysis.ts` — size: 905 code lines (tier 1) → `.vibecompact/findings/scripts__vibecheck-analysis.ts.md`
- `src/tools/tool-runners.ts` — arrival → `.vibecompact/findings/src__tools__tool-runners.ts.md`
- `src/audit/fleet-report.ts` — deadcode: unconsumed exports (some used internally — un-export, don't delete): findLedgerRepos, OPERATOR_RETRACTION, inferMechanism +4 → `.vibecompact/findings/src__audit__fleet-report.ts.md`
- `src/audit/lanes/arrival.ts` — deadcode: unconsumed exports (some used internally — un-export, don't delete): ARRIVAL_MIN_TOUCHES, ARRIVAL_WINDOW_DAYS, isSnapshotFile +5 → `.vibecompact/findings/src__audit__lanes__arrival.ts.md`
- `src/audit/lanes/duplication.ts` — deadcode: unconsumed exports (some used internally — un-export, don't delete): DIR_PAIR_MIN_LINES, countCodeLinesInSpan, mergedIntervals +5 → `.vibecompact/findings/src__audit__lanes__duplication.ts.md`
- `src/audit/lanes/deadcode.ts` — deadcode: unconsumed exports (some used internally — un-export, don't delete): SINGLE_SOURCE_DEMOTION, KNIP_FILES_MUTE_SHARE, KNIP_FILES_MUTE_MIN_CANDIDATES +4 → `.vibecompact/findings/src__audit__lanes__deadcode.ts.md`
- `src/audit/lanes/size.ts` — deadcode: unconsumed exports (some used internally — un-export, don't delete): SIZE_LANGUAGE_MULTIPLIERS, sizeMultiplier, isDataLanguage +3 → `.vibecompact/findings/src__audit__lanes__size.ts.md`
- `src/scoring/hierarchy.ts` — deadcode: unconsumed exports (some used internally — un-export, don't delete): SEVERITY_ORDER, compareSeverity, meetsSeverityThreshold +3 → `.vibecompact/findings/src__scoring__hierarchy.ts.md`
- `src/audit/lanes/consistency.ts` — deadcode: unconsumed exports (some used internally — un-export, don't delete): CONSISTENCY_CATEGORIES, copyArtifactBase, findCycleMembers +2 → `.vibecompact/findings/src__audit__lanes__consistency.ts.md`
- `src/audit/config.ts` — deadcode: unconsumed exports (some used internally — un-export, don't delete): DEFAULT_AUDIT_CONFIG, ResolvedLaneConfig, ResolvedDuplicationLaneConfig → `.vibecompact/findings/src__audit__config.ts.md`
- `src/audit/gate.ts` — deadcode: unconsumed exports (some used internally — un-export, don't delete): GATE_VOLUME_LINES, GATE_STALENESS_DAYS, GateReason → `.vibecompact/findings/src__audit__gate.ts.md`
- `src/audit/lanes/smells.ts` — deadcode: unconsumed exports (some used internally — un-export, don't delete): ANY_DENSITY_SCALE, buildSmellsLane, SmellsLaneEntry → `.vibecompact/findings/src__audit__lanes__smells.ts.md`
- `src/core/run-analyze.ts` — consistency → `.vibecompact/findings/src__core__run-analyze.ts.md`
- `src/utils/fix-templates.ts` — size: 535 code lines (tier 1) → `.vibecompact/findings/src__utils__fix-templates.ts.md`
- `src/utils/shared.ts` — arrival → `.vibecompact/findings/src__utils__shared.ts.md`
- `src/tools/runners/rust.ts` — arrival → `.vibecompact/findings/src__tools__runners__rust.ts.md`
- `src/tools/runners/python.ts` — arrival → `.vibecompact/findings/src__tools__runners__python.ts.md`
- `src/tools/runners/java.ts` — arrival → `.vibecompact/findings/src__tools__runners__java.ts.md`
- `src/audit/publish/github-cli.ts` — arrival → `.vibecompact/findings/src__audit__publish__github-cli.ts.md`
- `bin/cli.js` — arrival → `.vibecompact/findings/bin__cli.js.md`
- `src/tools/runners/security.ts` — arrival → `.vibecompact/findings/src__tools__runners__security.ts.md`
- `src/audit/cli.ts` — arrival → `.vibecompact/findings/src__audit__cli.ts.md`
- `src/parsers/index.ts` — arrival → `.vibecompact/findings/src__parsers__index.ts.md`
- `src/audit/ledger.ts` — size: 504 code lines (tier 1) → `.vibecompact/findings/src__audit__ledger.ts.md`
- `src/audit/runners/scc.ts` — deadcode: unconsumed exports (some used internally — un-export, don't delete): SCC_PINNED_VERSION, SccFileMetrics → `.vibecompact/findings/src__audit__runners__scc.ts.md`
- `src/audit/runners/type-coverage.ts` — deadcode: unconsumed exports (some used internally — un-export, don't delete): expandSolutionTsconfig, dependenciesInstalled → `.vibecompact/findings/src__audit__runners__type-coverage.ts.md`
- `src/audit/runners/vulture.ts` — deadcode: unconsumed exports (some used internally — un-export, don't delete): isUnpackingThrowaway, VultureItem → `.vibecompact/findings/src__audit__runners__vulture.ts.md`
- `src/core/repo-detect.ts` — smells → `.vibecompact/findings/src__core__repo-detect.ts.md`

_Cap: 2 more single-lane firings not packaged this run (per-lane cap 15: deadcode +2). They still fire in the machine data._

## Deletion candidates (single-signal, verify before acting)

Below-gate but directly actionable once verified. Verification = repo-wide search for string references, dynamic imports, and runner configs.

- `src/core/run-analyze.ts` — orphaned — zero import fan-in, no declared entry point

## Machine data

Full lane entries, clone partners, scores, and ledger state: `.vibecompact/audit.json` on the data branch, `.vibecompact/out/audit.json` in a local run.
