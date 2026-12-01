/**
 * The operator's decision labels survive vibeCheck's own updates, and a
 * declined finding is never filed again.
 */

import { describe, it, expect } from "vitest";
import { declinedFingerprints, withDecisionLabels } from "../src/github/issue-decisions.js";
import { selectIssueFindings } from "../src/github/issue-categories.js";
import { extractFingerprintFromBody, generateFingerprintMarker } from "../src/utils/fingerprints.js";
import { parseTrunkOutput } from "../src/parsers/typescript.js";
import type { ExistingIssue } from "../src/core/types.js";

const secret = (file: string) =>
  parseTrunkOutput({
    issues: [{ file, line: 3, column: 1, message: "API key", code: "generic-api-key", linter: "gitleaks", level: "high" }],
  })[0];

/** An issue as github.ts reads it back: the fingerprint comes out of the body marker. */
function closedIssue(number: number, fingerprint: string, labels: string[]): ExistingIssue {
  const body = `finding\n\n${generateFingerprintMarker(fingerprint)}`;
  const parsed = extractFingerprintFromBody(body);
  return {
    number,
    title: "[vibeCheck] gitleaks: generic-api-key",
    body,
    state: "closed",
    labels,
    metadata: parsed ? { fingerprint: parsed, lastSeenRun: 1, consecutiveMisses: 0 } : undefined,
  };
}

describe("withDecisionLabels", () => {
  it("keeps the operator's decision on an update", () => {
    const labels = withDecisionLabels(
      ["vibeCheck", "severity:high", "kind:secrets"],
      ["vibeCheck", "severity:medium", "vibecheck:approved"],
    );
    expect(labels).toEqual(["vibeCheck", "severity:high", "kind:secrets", "vibecheck:approved"]);
  });

  it("drops stale finding labels and adds nothing when there is no decision", () => {
    expect(withDecisionLabels(["vibeCheck", "severity:high"], ["vibeCheck", "severity:low", "tool:x"])).toEqual([
      "vibeCheck",
      "severity:high",
    ]);
  });
});

describe("declined findings", () => {
  it("collects only issues labelled declined", () => {
    const a = secret("a.ts");
    const b = secret("b.ts");
    const declined = declinedFingerprints([
      closedIssue(1, a.fingerprint, ["vibeCheck", "vibecheck:declined"]),
      closedIssue(2, b.fingerprint, ["vibeCheck"]),
    ]);
    expect([...declined]).toEqual([a.fingerprint]);
  });

  it("are not selected again, and are not counted as out of scope", () => {
    const a = secret("a.ts");
    const b = secret("b.ts");
    const selection = selectIssueFindings(
      [a, b],
      { severity_threshold: "info", confidence_threshold: "low" },
      new Set([a.fingerprint]),
    );
    expect(selection.selected).toEqual([b]);
    expect(selection.skippedDeclined).toBe(1);
    expect(selection.outOfScope.size).toBe(0);
  });
});
