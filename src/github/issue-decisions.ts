/**
 * The operator's decision on a vibeCheck issue, recorded as a label.
 *
 * vibeCheck files issues; it never decides whether one gets fixed. That call
 * is made by the operator (their sweep tooling asks) and kept on the issue
 * itself, so every run and every coordinator sees it:
 *
 *   vibecheck:approved  fix it; a dispatch run may pick it up
 *   vibecheck:deferred  asked, not now; do not ask again on every run
 *   vibecheck:declined  will not be fixed; the issue is closed and the
 *                       finding is never filed again
 */

import type { ExistingIssue } from "../core/types.js";

const DECISION_LABEL_PREFIX = "vibecheck:";
export const DECLINED_LABEL = "vibecheck:declined";

export const DECISION_LABELS = [
  { name: "vibecheck:approved", color: "0e8a16", description: "Operator approved a fix for this vibeCheck finding" },
  { name: "vibecheck:deferred", color: "fbca04", description: "Operator asked to leave this vibeCheck finding for later" },
  { name: DECLINED_LABEL, color: "cccccc", description: "Operator declined this vibeCheck finding; it is not filed again" },
];

/**
 * The labels an update writes: the finding's labels plus the operator's
 * decision labels already on the issue, which an update must never strip.
 */
export function withDecisionLabels(findingLabels: string[], existingLabels: string[]): string[] {
  const decisions = existingLabels.filter(
    (label) => label.startsWith(DECISION_LABEL_PREFIX) && !findingLabels.includes(label),
  );
  return [...findingLabels, ...decisions];
}

/** Fingerprints of the findings the operator declined. */
export function declinedFingerprints(closedIssues: ExistingIssue[]): Set<string> {
  const declined = new Set<string>();
  for (const issue of closedIssues) {
    if (issue.labels.includes(DECLINED_LABEL) && issue.metadata?.fingerprint) {
      declined.add(issue.metadata.fingerprint);
    }
  }
  return declined;
}
