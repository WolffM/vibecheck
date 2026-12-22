/**
 * Which findings are worth a GitHub issue.
 *
 * Per-finding style lint (markdownlint, yamllint, ESLint style, mypy, PMD)
 * filed hundreds of issues in early 2026 and almost none were acted on. An
 * issue is now filed only for a finding in one of these categories; the rest
 * still reach SARIF and the LLM JSON, but never the issue tracker.
 */

import {
  ISSUE_CATEGORIES,
  type Confidence,
  type Finding,
  type IssueCategory,
  type Severity,
} from "../core/types.js";
import { isTestFile } from "../audit/git-arrival.js";
import { meetsThresholds } from "../scoring/index.js";

/** knip issue types that mean unused code or unused dependencies. */
const KNIP_DEAD_CODE_TYPES = new Set([
  "files",
  "dependencies",
  "devDependencies",
  "optionalPeerDependencies",
  "exports",
  "nsExports",
  "types",
  "nsTypes",
  "enumMembers",
  "classMembers",
]);

const TOOL_CATEGORY: Record<string, IssueCategory> = {
  opengrep: "security",
  gitleaks: "secrets",
  trufflehog: "secrets",
  "osv-scanner": "vulnerable-deps",
  "cargo-audit": "vulnerable-deps",
  vulture: "dead-code",
  jscpd: "duplicate-code",
  checkov: "workflow-config",
  actionlint: "workflow-config",
};

/**
 * A check whose findings are never filed, though SARIF and the LLM JSON keep
 * them. The merge gives a file's unfiled checks a group of their own (see
 * mergeIssues), so they neither rate nor carry the file's other findings,
 * and the filter drops that group.
 *
 * - Bandit's B101 (assert_used). An assert is a security problem where
 *   `python -O` strips it; in 81 approved and 166 declined Python findings
 *   across the fleet (#685) no assert was ever the real one: they check tests,
 *   build scripts and type narrowing.
 * - Opengrep's registry rules under an `audit` segment
 *   (`python.lang.security.audit.dangerous-subprocess-use-audit`). They match
 *   a call shape, not a flow, and are meant for a manual review. No opengrep
 *   finding has ever been approved on a WolffM repo.
 */
export function isUnfiledCheck(tool: string, ruleId: string): boolean {
  switch (tool.toLowerCase()) {
    case "bandit":
      return ruleId === "B101";
    case "opengrep":
      return ruleId.split(".").includes("audit");
    default:
      return false;
  }
}

/** A finding, merged or not, made of unfiled checks only. */
const isUnfiledFinding = (finding: Finding) =>
  finding.ruleId.split("+").every((rule) => isUnfiledCheck(finding.tool, rule));

/** Paths whose code does not ship: tests (as the audit reads them) and docs. */
const isOffProductPath = (path: string) => isTestFile(path) || /(^|\/)docs\//.test(path);

/**
 * Bandit in a test or under `docs/`. A test builds fixtures, writes to temp
 * paths and runs subprocesses on purpose, and `docs/` holds notes and one-off
 * scripts nothing runs. Of 166 Python security issues declined on 2026-12-17
 * (#685), 88 were in such files; of 81 approved across the fleet, the three
 * there (two `docs/planning/` B608s, a `tests/` B310) were false positives.
 */
const isOffProductBandit = (finding: Finding) =>
  finding.tool.toLowerCase() === "bandit" &&
  finding.locations.length > 0 &&
  finding.locations.every((loc) => isOffProductPath(loc.path));

/** The issue category a finding belongs to, or null when it is not issue-worthy. */
export function issueCategory(finding: Finding): IssueCategory | null {
  const tool = finding.tool.toLowerCase();
  if (isUnfiledFinding(finding)) return null;
  const fixed = TOOL_CATEGORY[tool];
  if (fixed) return fixed;

  switch (tool) {
    case "bandit":
      return isOffProductBandit(finding) ? null : "security";
    case "knip":
      return KNIP_DEAD_CODE_TYPES.has(finding.ruleId) ? "dead-code" : null;
    case "dependency-cruiser":
      return finding.ruleId === "no-circular" ? "circular-imports" : null;
    case "cargo-deny":
      // Only the advisories check is about vulnerabilities; bans, licenses
      // and sources are policy.
      return finding.layer === "security" ? "vulnerable-deps" : null;
    case "trivy":
      return /^(CVE|GHSA)-/i.test(finding.ruleId)
        ? "vulnerable-deps"
        : "workflow-config";
    default:
      return null;
  }
}

export interface IssueSelection {
  /** Findings that get an issue. */
  selected: Finding[];
  /** Fingerprints still detected but filtered out (category or threshold). */
  outOfScope: Set<string>;
  skippedCategory: number;
  skippedBelowThreshold: number;
  /** Findings the operator declined (see issue-decisions.ts). */
  skippedDeclined: number;
}

/**
 * Pick the findings that become issues: not declined by the operator, in an
 * enabled category, then at or above the severity and confidence thresholds.
 */
export function selectIssueFindings(
  findings: Finding[],
  filter: {
    categories?: readonly IssueCategory[];
    severity_threshold: Severity | "info";
    confidence_threshold: Confidence;
  },
  declined: ReadonlySet<string> = new Set(),
): IssueSelection {
  const enabled = new Set(filter.categories ?? ISSUE_CATEGORIES);
  const outOfScope = new Set<string>();
  let skippedCategory = 0;
  let skippedBelowThreshold = 0;
  let skippedDeclined = 0;

  const selected = findings.filter((finding) => {
    if (declined.has(finding.fingerprint)) {
      skippedDeclined++;
      return false;
    }
    const category = issueCategory(finding);
    if (!category || !enabled.has(category)) {
      skippedCategory++;
      outOfScope.add(finding.fingerprint);
      return false;
    }
    if (
      !meetsThresholds(
        finding.severity,
        finding.confidence,
        filter.severity_threshold,
        filter.confidence_threshold,
      )
    ) {
      skippedBelowThreshold++;
      outOfScope.add(finding.fingerprint);
      return false;
    }
    return true;
  });

  return {
    selected,
    outOfScope,
    skippedCategory,
    skippedBelowThreshold,
    skippedDeclined,
  };
}
