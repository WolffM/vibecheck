# vibeCheck: features

## Static analysis and issues

The default mode (`mode: analyze` in `action.yml`, the default). On a run,
vibeCheck detects the repo's languages and monorepo shape, then runs the
matching tools:

| Language              | Tools                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------ |
| TypeScript/JavaScript | Trunk (wraps ESLint and others), `tsc`, `jscpd`, dependency-cruiser, `knip`, Opengrep (security) |
| Python                | Ruff, Mypy, Bandit                                                                               |
| Java                  | PMD, SpotBugs                                                                                    |
| Kotlin                | `detekt`                                                                                         |
| Rust                  | Clippy, `cargo-audit`, `cargo-deny`                                                              |

A language counts when a file of it is anywhere in what git tracks, not only
near the root. Build output and vendored directories (`node_modules`,
`dist`, `target`, `.venv` and the like) don't count. TypeScript and
JavaScript are the exception: they need a `package.json` or `tsconfig.json`
at the root, which is where knip and dependency-cruiser run. A tool's
cadence (`enabled: weekly` in the config, and every tool's default) says how
often it runs, and only where its language is present. `enabled: true` runs
it regardless.

In a repo without `.trunk/trunk.yaml`, vibeCheck runs `trunk init` first,
which enables every linter trunk suggests for the repo, each at its newest
release. Where the repo installs ESLint, Prettier or Stylelint itself,
vibeCheck moves trunk's copy to the repo's installed version, because trunk
runs it with the repo's own config and plugins. A newer major can crash on
plugins written for the repo's version, and then that linter reports nothing
for the whole repo. vibeCheck
never runs grype under trunk, even where the repo's own config enables it.
Trunk stores grype's 3.5 GB vulnerability database in each checkout's own
cache, so it filled runner disks. Vulnerable dependencies come from
osv-scanner, which reads the same lockfiles. When Trunk also runs Ruff,
Bandit or Mypy and vibeCheck ran that tool itself, only vibeCheck's own
findings are kept. Trunk's output leaves out Bandit's own confidence, and
Trunk doesn't run Bandit on every runner, so its copy gave the same finding
a different rating from one scan to the next. Trunk's copy is used only when
vibeCheck's own run gave no readable report.

Findings are normalized, scored by severity and confidence, and written out
two ways: a SARIF file for GitHub Code Scanning with every finding, and a
GitHub issue for each finding in an issue category:

| Category (`kind:` label) | From                                                                                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `security`               | Opengrep (except an unpinned action of the repo's own owner, and the registry's `audit` rules), Bandit (except in a test file or under `docs/`, and `assert`, B101) |
| `secrets`                | gitleaks, trufflehog                                                                                                                                                |
| `vulnerable-deps`        | osv-scanner, `cargo-audit`, `cargo-deny` advisories                                                                                                                 |
| `dead-code`              | `knip` (unused files, exports, types, deps), vulture                                                                                                                |
| `duplicate-code`         | `jscpd`, in code only (not JSON, markdown, text or generated files)                                                                                                 |
| `circular-imports`       | dependency-cruiser `no-circular`, on the repo's own code (TypeScript included; `node_modules` is not followed) unless the repo has its own config                   |
| `workflow-config`        | checkov, actionlint                                                                                                                                                 |

Style lint, type errors and the rest (ESLint, Ruff, Mypy, markdownlint,
yamllint, PMD, Clippy, `tsc`) never become issues: in early 2026 they filed
hundreds that nobody acted on, and a repo's own CI is where they belong.
`issues.categories` in the config narrows the list. An open issue whose
finding is still detected but now falls outside the categories is closed
with a comment saying so, not as "resolved".

vibeCheck never decides whether an issue gets fixed. The operator does,
and the decision is a label on the issue that vibeCheck's own updates never
strip. `vibecheck:approved` means fix it and `vibecheck:deferred` means not
now. `vibecheck:declined` closes the issue, and that finding is never filed
again. The operator's own tooling asks the question and sets the label.

Each finding is its own issue. Issues are deduplicated by a fingerprint of
the tool, rule, file, a line bucketed to ±20 lines, and the normalized
message, so a finding survives minor code movement without being re-filed.
One tool's findings in one file are then filed as one issue, which carries
the fingerprint of that tool and file, and is rated and named by its worst
finding. A check that is never filed (Bandit's asserts, Opengrep's audit
rules) is kept apart from the file's other findings, so it neither rides
along on their issue nor rates it. In the 81 Bandit issues the operator
approved across the fleet by 2026-12-22, the real finding was never an
assert or in a test or `docs/`, and no Opengrep finding was ever approved.
Of 166 declined on 2026-12-17, 96 were only those; the other 70 hold rules
that also found the real ones (a `urlopen` of an env-chosen URL, a caller's
URL in a subprocess argv, a swallowed exception).
A Bandit rating is never `critical`: its HIGH is filed as `high`.
An issue matches only the finding its fingerprint names; looser matching by
tool, rule or title only adopts issues filed before fingerprints existed.
Two open issues are duplicates only when they carry the same fingerprint:
the one the run matched is kept and the other is closed, naming it. A
title is never evidence. Two findings of one rule in different files have
titles that differ only by the file, and matching on the title with the file
removed once closed live findings as each other's duplicates (#623). ADO
work items follow the same rule. A
body over GitHub's 65,536-character limit is cut down, keeping its
fingerprint, and one issue GitHub refuses no longer stops the rest being
filed: the run still fails, naming it. A tool that crashes (a process killed
by a signal, such as a native binary the runner's CPU cannot run) is not
read as "no findings": its open issues stay open, and the run fails naming
the tool and the machine. A crashed command is never retried through
`npx`. knip that runs but prints no JSON report is treated the same way,
except that it warns rather than fails: the warning carries its exit status
and the start of what it printed. A linter that fails under Trunk (Trunk
lists it under `taskFailures`, apart from its issues) warns the same way,
naming the linter, how many runs failed, and Trunk's reason. The exception
is a linter vibeCheck also runs itself, which only gets a log line when its
own run reads cleanly. Every scan also logs one line naming each linter
Trunk ran and each that failed. A report with
text printed ahead of it
(the target's own config logging while the tool loads it) is still read.

The JS/TS tools vibeCheck brings with it (dependency-cruiser, jscpd, knip,
and typescript) are exact pins in its own `package.json`, installed from its
frozen lockfile. Every scan runs those copies by absolute path, never a PATH
or `npx` lookup, and logs each one's version and path the first time it
runs. A copy that reports a version other than its pin is a warning. `tsc`
is the one exception: it runs the repo's own compiler when the repo has one,
and the log says so.

Use it by adding `.github/workflows/vibecheck.yml` (see
[one-click install](#one-click-install)) and running it from the repo's
Actions tab, or on a schedule. `severity_threshold` and
`confidence_threshold` control the noise floor; `skip_issues: "true"` runs
it as a dry run that writes no issues. It does not fix anything itself
(except through [autofix PRs](#autofix-prs)) and it does not run
continuously — only on dispatch or whatever schedule the workflow sets.

A run writes two output artifacts: `results.sarif` (SARIF 2.1.0, for
GitHub Code Scanning) and `results.llm.json` (the same findings, structured
for an AI agent to read directly). Each filed issue carries a summary (the
tool, rule, severity and confidence), the file location as a clickable
GitHub link, a code snippet as evidence, a suggested fix with acceptance
criteria, and a hidden fingerprint for deduplication.

A severity is `critical` (security vulnerabilities, data loss risks),
`high` (type errors, circular dependencies, forbidden imports), `medium`
(code smells, unused code, complexity), `low` (style issues, minor
suggestions) or `info` (purely stylistic). A confidence is `high` (definite
issues: type errors, exact duplicates), `medium` (likely issues that may
need context) or `low` (suggestions, style preferences). The default is
`severity >= medium` and `confidence >= low`.

**What it does not do.** It does not suppress a finding for you. To stop
one recurring: fix it; add the tool's own inline suppression comment;
configure the tool to ignore that rule; or add the path to the tool's own
ignore list. A tree the repo does not own (a vendored checkout) goes in
`audit.exclude` in `vibecheck.json`: those path prefixes drop findings from
every scanner, as well as from the vibeCompact audit lanes.

## One-click install

A hosted page, `docs/install.html` (added `78e9227`, 2026-01-06, as "add
one-click install page"), served from GitHub Pages at
`wolffm.github.io/vibecheck/install`. Enter a repo name and it opens a PR
adding the standard `vibecheck.yml` workflow, rather than hand-copying YAML
from the README. It covers the analyze-mode workflow only; audit mode's
workflow is copied from `starter-workflow/vibecompact.yml` instead, because
its permissions and delivery are different enough that a hand-written
variant tends to drift.

## Autofix PRs

Some findings — ESLint formatting, Ruff style — have a command that fixes
them mechanically and safely. With `autofix_prs: "true"` on the action
(requires `contents: write` and `pull-requests: write`), vibeCheck groups
those findings by tool, runs the fix command, and opens a PR with the
result instead of filing an issue for them. It only ever proposes the PR;
nothing merges itself. Findings with no registered safe-fix command are
unaffected and still become issues as usual.

## Azure DevOps delivery

An alternative to GitHub issues for a repo whose work tracking is Azure
DevOps: the same findings, deduplicated the same way, created and updated
as ADO work items instead (`src/ado/ado-api.ts`, `src/ado/findings-to-workitems.ts`,
added `2c3ad58` as "add ADO work item support with --target ado flag",
2026-03-02). It needs `ADO_ORG`, `ADO_PROJECT` and `ADO_PAT` (a personal
access token) set in the environment; an optional `ADO_AREA_PATH` files
work items under a specific area. It is a destination, not a second
analysis pass — the same findings go to one place or the other, not both.

## The vibeCompact audit

A different question than analyze mode: not "what is wrong right now" but
"what does this file's own history and shape say, repeatedly". Six
independent lanes score every tracked file:

- `size` (code lines against a language-adjusted tier);
- `arrival` (the share of a file's commits that landed with no reaching
  test);
- `deadcode` (unused exported surface, via `knip` for TS/JS and `vulture`
  for Python);
- `duplication` (via `jscpd`);
- `smells` (`any`-density, via `type-coverage`); and
- `consistency` (copy artifacts, orphans, import cycles).

A file is only reported as a finding when at least two lanes agree on it
(`src/audit/index.ts`). It was split out from vibeCheck's own identity on
2026-08-08: a distinct workflow (`vibecompact.yml`), a distinct data
directory (`.vibecompact/`, with the earlier `.vibecheck/` still read for
compatibility) and a distinct branch (`vibecompact/data`), "so the audit
product no longer shares vibeCheck's identity" (`0db9fe9`).

Delivery is two surfaces: a living issue that is always the current
picture, and an **episodic findings PR** that opens only when new findings
fire since the last one was closed. Closing that PR (never merging it) is
what the ledger records as the batch being acknowledged, so the same
findings don't reopen a PR next run. A protected default branch gets this
PR-based delivery automatically; a repo that instead gives the workflow a
token that can push its default branch gets the data committed straight to
`vibecompact/data`. Set `audit.data_pr: "never"` in `vibecompact.json` to
disable findings PRs entirely. Run it from the canonical
`starter-workflow/vibecompact.yml` on a schedule, or by hand with
`vibecheck audit`.

## Verdicts and the ledger

A human reviewing an audit finding records one of four verdicts from the
CLI — `vibecheck justify|wontfix|noise|detector-gap <lane>:<path> --reason "..."`
— and it is kept forever in `.vibecompact/ledger.jsonl`, an append-only,
ULID-keyed log that every later run reads before deciding what's new.
`justify` and `wontfix` close a specific finding. `noise` additionally
raises that lane's floor repo-wide, since a lane that is wrong about one
file is probably wrong about others like it. `detector-gap` records that
the finding is mechanically wrong, and never ratchets anything; it exists
because maintainers found a floor-wide consequence too costly to accept for
a true detector bug, and were filing GitHub issues about it instead of
telling the ledger. `vibecheck floors reset <lane>` reverses a floor raise.
`vibecheck fleet-report` aggregates `detector-gap` verdicts filed across
sibling repos running the same audit, so a defect confirmed once doesn't
need re-confirming everywhere it fires.

## Triage and the agent skill

`vibecheck triage` walks every open audit finding from the terminal one at
a time and files the verdict interactively instead of editing the ledger by
hand. `vibecheck skill emit [--dir <dir>]` writes the same workflow out as
an agent skill file. An AI agent triaging a repo's findings then follows the
same justify/wontfix/noise/detector-gap vocabulary a person would, including
the rule that a `noise` verdict raises a floor and should not be used to
dodge a real finding.

## Trivia

The audit's six-lane design was dogfooded on this repo before being offered
to any other: the first evidence notes and ledger entries for it are dated
2026-08-05 (`c1be94a`), three days before the rename that gave it its own
name.
