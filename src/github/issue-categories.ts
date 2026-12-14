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
 * Bandit's B101 (assert_used) in a test file. An assert is a security problem
 * where `python -O` strips it from production code; in a test it is how the
 * test checks. Since vibeCheck reads bandit's own ratings (B101 is LOW/HIGH,
 * over the issue thresholds), hadoku-housemodel filed one issue per test file
 * for it. The merge keeps these apart from the file's other bandit findings
 * (see buildMergeKey), so they are dropped here while a B108 or B608 beside
 * them is still judged on its own. Before 2026-12-14 a test file with any
 * other bandit rule was filed with its asserts folded in. A B101 in
 * production code is still an issue.
 */
export function isTestAssert(finding: Finding): boolean {
  return (
    finding.tool.toLowerCase() === "bandit" &&
    finding.ruleId === "B101" &&
    finding.locations.length > 0 &&
    finding.locations.every((loc) => isTestFile(loc.path))
  );
}

/** The issue category a finding belongs to, or null when it is not issue-worthy. */
export function issueCategory(finding: Finding): IssueCategory | null {
  const tool = finding.tool.toLowerCase();
  const fixed = TOOL_CATEGORY[tool];
  if (fixed) return fixed;

  switch (tool) {
    case "bandit":
      return isTestAssert(finding) ? null : "security";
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
