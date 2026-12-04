/**
 * bandit's B101 (assert_used) in a test file is not an issue.
 *
 * Once vibeCheck read bandit's own ratings (B101 is LOW/HIGH, over the issue
 * thresholds), hadoku-housemodel filed one issue per test file for asserts:
 * 32 open on 2026-12-04, of 37 across the fleet. An assert is a security
 * problem where `python -O` strips it from production code; in a test it is
 * how the test checks.
 *
 * The fixture is bandit 1.9.4's own JSON for three housemodel files, run
 * through the same merge a scan does.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { issueCategory } from "../src/github/issue-categories.js";
import { parseBanditOutput } from "../src/parsers/index.js";
import { deduplicateFindings, mergeIssues } from "../src/utils/fingerprints.js";

const raw = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "bandit-asserts", "bandit.json"), "utf-8"));
const merged = mergeIssues(deduplicateFindings(parseBanditOutput(raw)), "same-file-tool");
const byFile = (name: string) => {
  const found = merged.filter((f) => f.locations.some((l) => l.path.endsWith(name)));
  expect(found).toHaveLength(1);
  return found[0];
};

it("asserts alone in a test file are not issue-worthy", () => {
  expect(byFile("tests/test_config.py").ruleId).toBe("B101");
  expect(issueCategory(byFile("tests/test_config.py"))).toBeNull();
});

it("a test file with any other bandit rule is still a security issue", () => {
  expect(byFile("tests/test_erase.py").ruleId).toContain("B105");
  expect(issueCategory(byFile("tests/test_erase.py"))).toBe("security");
});

it("asserts in production code are still a security issue", () => {
  expect(byFile("parsers/irs_wage_income.py").ruleId).toBe("B101");
  expect(issueCategory(byFile("parsers/irs_wage_income.py"))).toBe("security");
});
