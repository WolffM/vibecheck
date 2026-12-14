/**
 * bandit's B101 (assert_used) in a test file is not an issue, and it does not
 * take the test file's other bandit findings down with it or ride along on
 * them.
 *
 * Once vibeCheck read bandit's own ratings (B101 is LOW/HIGH, over the issue
 * thresholds), hadoku-housemodel filed one issue per test file for asserts:
 * 32 open on 2026-12-04, of 37 across the fleet. An assert is a security
 * problem where `python -O` strips it from production code; in a test it is
 * how the test checks. Until 2026-12-14 a test file with any other bandit
 * rule merged its asserts into that rule's issue: one repo's
 * B108+B101 issues held one `/tmp` path and a dozen asserts each.
 *
 * Both fixtures are bandit 1.9.4's own JSON, run through the same merge a
 * scan does: bandit-asserts for three housemodel files, bandit-test-merge for
 * a test file with a hard-coded `/tmp` path and asserts, a production file
 * with an assert, and a test file with asserts only.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Finding } from "../src/core/types.js";
import { issueCategory } from "../src/github/issue-categories.js";
import { parseBanditOutput } from "../src/parsers/index.js";
import { computeFingerprint, deduplicateFindings, mergeIssues } from "../src/utils/fingerprints.js";

function scan(fixture: string): Finding[] {
  const raw = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", fixture, "bandit.json"), "utf-8"));
  return mergeIssues(deduplicateFindings(parseBanditOutput(raw)), "same-file-tool");
}

const inFile = (merged: Finding[], name: string) =>
  merged.filter((f) => f.locations.some((l) => l.path.endsWith(name)));

const filed = (merged: Finding[], name: string) =>
  inFile(merged, name).filter((f) => issueCategory(f) !== null);

describe("housemodel", () => {
  const merged = scan("bandit-asserts");

  it("asserts alone in a test file are not issue-worthy", () => {
    expect(inFile(merged, "tests/test_config.py").map((f) => f.ruleId)).toEqual(["B101"]);
    expect(filed(merged, "tests/test_config.py")).toEqual([]);
  });

  it("a test file's other bandit rules are filed without its asserts", () => {
    const [issue] = filed(merged, "tests/test_erase.py");
    expect(filed(merged, "tests/test_erase.py")).toHaveLength(1);
    expect(issue.ruleId.split("+").sort()).toEqual(["B105", "B106", "B310", "B608"]);
  });

  it("the worst rule rates a merged finding, not the first one in the file", () => {
    // B105 (bandit LOW/MEDIUM) comes first; B310 (MEDIUM/HIGH) is the worst.
    const [issue] = filed(merged, "tests/test_erase.py");
    expect([issue.severity, issue.confidence]).toEqual(["high", "high"]);
    expect(issue.message).toMatch(/^Audit url open for permitted schemes/);
  });

  it("asserts in production code are still a security issue", () => {
    const [issue] = filed(merged, "parsers/irs_wage_income.py");
    expect(issue.ruleId).toBe("B101");
    expect(issueCategory(issue)).toBe("security");
  });
});

describe("a test file with B108 and B101", () => {
  const merged = scan("bandit-test-merge");

  it("files only the B108, rated as bandit rates B108", () => {
    const issues = filed(merged, "tests/e2e/test_volume_page.py");
    expect(issues).toHaveLength(1);
    expect(issues[0].ruleId).toBe("B108");
    expect(issues[0].locations.map((l) => l.startLine)).toEqual([2]);
    // bandit MEDIUM/MEDIUM, which vibeCheck maps to high/medium.
    expect([issues[0].severity, issues[0].confidence]).toEqual(["high", "medium"]);
  });

  it("keeps its asserts as a finding of their own that is not filed", () => {
    const asserts = inFile(merged, "tests/e2e/test_volume_page.py").filter((f) => f.ruleId === "B101");
    expect(asserts).toHaveLength(1);
    // Lines 7 and 8 share a fingerprint line bucket, so dedup keeps line 7.
    expect(asserts[0].locations.map((l) => l.startLine)).toEqual([7]);
    expect(issueCategory(asserts[0])).toBeNull();
  });

  it("keeps the file's fingerprint, so the open B108+B101 issue is updated in place", () => {
    // The merge key a scan used before the asserts were split off: tool|file.
    const [issue] = filed(merged, "tests/e2e/test_volume_page.py");
    expect(issue.fingerprint).toBe(computeFingerprint("bandit|server/tests/e2e/test_volume_page.py"));
  });

  it("still files a B101 in production code", () => {
    const issues = filed(merged, "server/app/volumes.py");
    expect(issues.map((f) => f.ruleId)).toEqual(["B101"]);
  });

  it("files nothing for a test file with asserts only", () => {
    expect(inFile(merged, "tests/test_names.py")).toHaveLength(1);
    expect(filed(merged, "tests/test_names.py")).toEqual([]);
  });
});
