/**
 * Security Tool Parsers
 *
 * Parsers for cross-language security analysis tools:
 * - Opengrep (security vulnerability detection; semgrep-compatible JSON output)
 */

import { buildLocation, createFinding, parseResults } from "../utils/parser-utils.js";
import { mapOpengrepConfidence, mapOpengrepSeverity } from "../scoring/index.js";
import type { Finding } from "../core/types.js";

// ============================================================================
// Helpers
// ============================================================================

/**
 * Shorten an opengrep rule ID for display in titles.
 * Extracts the meaningful part from patterns like:
 * - python.lang.security.audit.exec-detected.exec-detected -> exec-detected
 * - javascript.lang.security.detect-child-process.detect-child-process -> detect-child-process
 */
/**
 * opengrep names a rule after the path of the config it came from, so a rule
 * loaded from the runner's temp clone of opengrep-rules arrives as
 * `home.hadoku-ci..hadoku.jit.slot0._work._temp.opengrep-rules.yaml.github-actions...`.
 * The fingerprint includes the rule ID, so the same finding scanned on slot1
 * would look new: closed as resolved and filed again. Keep only the part of
 * the ID that names the rule.
 */
function stableOpengrepRuleId(checkId: string): string {
  const at = checkId.indexOf("opengrep-rules.");
  return at === -1 ? checkId : checkId.slice(at + "opengrep-rules.".length);
}

function shortenOpengrepRuleId(ruleId: string): string {
  const parts = ruleId.split(".");

  // If the last two parts are identical (common rule-id pattern), use just one
  if (parts.length >= 2 && parts[parts.length - 1] === parts[parts.length - 2]) {
    return parts[parts.length - 1];
  }

  // Otherwise use the last part
  if (parts.length > 0) {
    return parts[parts.length - 1];
  }

  return ruleId;
}

// ============================================================================
// Opengrep Parser
// ============================================================================

interface OpengrepResult {
  check_id: string;
  path: string;
  start: { line: number; col: number };
  end: { line: number; col: number };
  extra: {
    message: string;
    severity: string;
    metadata?: {
      confidence?: string;
      [key: string]: unknown;
    };
    fix?: string;
    lines?: string;
    metavars?: Record<string, { abstract_content?: string }>;
  };
}

export interface OpengrepOutput {
  results: OpengrepResult[];
}

const UNPINNED_ACTION_RULE = "third-party-action-not-pinned-to-commit-sha";

/**
 * The owner of the action a `uses:` match names (`owner/repo[/path]@ref`),
 * lower-cased, or undefined when the match names no owner.
 */
function actionOwner(result: OpengrepResult): string | undefined {
  const uses =
    result.extra.metavars?.$USES?.abstract_content ??
    result.extra.lines?.match(/uses:\s*["']?([^\s"']+)/)?.[1];
  return uses?.match(/^([A-Za-z0-9-]+)\/[^@\s]+@/)?.[1].toLowerCase();
}

/**
 * The unpinned-action rule treats every owner but `actions/` and `github/` as
 * a third party, so it flagged each fleet repo's own `WolffM/hadoku-actions/*@v1`
 * (118 of 119 open findings on 2026-12-06, #662). An action of the scanned
 * repo's own owner shares the workflow's trust boundary, and its moving tag is
 * the deliberate release channel, so those matches are not findings.
 */
function isFirstPartyUnpinnedAction(result: OpengrepResult, repoOwner?: string): boolean {
  if (!repoOwner || !result.check_id.endsWith(UNPINNED_ACTION_RULE)) return false;
  return actionOwner(result) === repoOwner.toLowerCase();
}

/**
 * Parse opengrep JSON output into Findings. `repoOwner` is the scanned repo's
 * owner, whose own actions are not third-party.
 */
export function parseOpengrepOutput(output: OpengrepOutput, repoOwner?: string): Finding[] {
  const results = output.results.filter((r) => !isFirstPartyUnpinnedAction(r, repoOwner));
  return parseResults(results, (result) => {
    const hasAutofix = !!result.extra.fix;
    const ruleId = stableOpengrepRuleId(result.check_id);
    const shortRuleId = shortenOpengrepRuleId(ruleId);
    const metadata = result.extra.metadata || {};

    // Extract CWE labels from metadata
    const extraLabels: string[] = [];
    if (metadata.cwe && Array.isArray(metadata.cwe)) {
      for (const cwe of metadata.cwe) {
        const cweMatch = (cwe as string).match(/CWE-(\d+)/);
        if (cweMatch) {
          extraLabels.push(`cwe:${cweMatch[1]}`);
        }
      }
    }

    // Extract evidence links from metadata references + source URL
    const evidenceLinks: string[] = [];
    if (metadata.references && Array.isArray(metadata.references)) {
      evidenceLinks.push(...(metadata.references as string[]));
    }
    if (metadata.source && typeof metadata.source === "string") {
      evidenceLinks.push(metadata.source);
    }
    if (metadata.shortlink && typeof metadata.shortlink === "string") {
      evidenceLinks.push(metadata.shortlink);
    }
    // Add OWASP references
    if (metadata.owasp && Array.isArray(metadata.owasp)) {
      for (const owasp of metadata.owasp) {
        if (typeof owasp === "string" && owasp.includes("A0")) {
          // Don't add as URL - just note it. The issue formatter handles CWE links.
        }
      }
    }

    const evidence: { snippet?: string; links?: string[] } = {};
    if (result.extra.lines) {
      evidence.snippet = result.extra.lines;
    }
    if (evidenceLinks.length > 0) {
      evidence.links = evidenceLinks;
    }

    return createFinding({
      result,
      tool: "opengrep",
      ruleId,
      title: `Opengrep: ${shortRuleId}`,
      message: result.extra.message,
      severity: mapOpengrepSeverity(result.extra.severity),
      confidence: mapOpengrepConfidence(
        result.extra.metadata?.confidence as string | undefined,
      ),
      location: buildLocation(
        result.path,
        result.start.line,
        result.start.col,
        result.end.line,
        result.end.col,
      ),
      hasAutofix,
      evidence: Object.keys(evidence).length > 0 ? evidence : undefined,
      extraLabels,
    });
  });
}
