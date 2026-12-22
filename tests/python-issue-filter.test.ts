/**
 * Which Python security findings become issues (#685).
 *
 * The 2026-12-17 decision pass declined 166 of 168 bandit and opengrep issues
 * across 9 repos, and found 2 real. Replaying the issue pipeline over the
 * same commits showed what can go without losing a real one, checked against
 * all 81 approved bandit issues on WolffM repos as well:
 *
 * - bandit in a test file or under `docs/`: 88 of the 166, and the three
 *   approved ones there were false positives;
 * - bandit's B101 (assert) anywhere: never the real finding;
 * - opengrep's `audit` rules: no opengrep finding was ever approved.
 *
 * B310, B603, B607, B608, B110 and B112 stay: each was the real finding in an
 * approved issue (an env-chosen URL opened with any scheme, a caller's URL put
 * bare into a yt-dlp argv, a swallowed exception).
 *
 * Fixtures are the tools' own JSON: bandit-asserts (three hadoku-housemodel
 * files), bandit-test-merge (a test file with a `/tmp` path and asserts), and
 * python-issue-filter (bandit 1.9.4 and opengrep 1.26.0 over the tree in its
 * README).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Finding } from "../src/core/types.js";
import { issueCategory } from "../src/github/issue-categories.js";
import { parseBanditOutput, parseOpengrepOutput } from "../src/parsers/index.js";
import { computeFingerprint, deduplicateFindings, mergeIssues } from "../src/utils/fingerprints.js";

const fixture = (dir: string, file: string) =>
  JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", dir, file), "utf-8"));

const merge = (findings: Finding[]) => mergeIssues(deduplicateFindings(findings), "same-file-tool");
const bandit = (dir: string) => merge(parseBanditOutput(fixture(dir, "bandit.json")));

const inFile = (merged: Finding[], name: string) =>
  merged.filter((f) => f.locations.some((l) => l.path.endsWith(name)));

const filed = (merged: Finding[], name: string) =>
  inFile(merged, name).filter((f) => issueCategory(f) !== null);

describe("bandit in a test file", () => {
  it("files nothing, the file's B310 and B608 included", () => {
    const merged = bandit("bandit-asserts");
    expect(inFile(merged, "tests/test_erase.py").length).toBeGreaterThan(0);
    expect(filed(merged, "tests/test_erase.py")).toEqual([]);
    expect(filed(merged, "tests/test_config.py")).toEqual([]);
  });

  it("files nothing for a hard-coded /tmp path", () => {
    const merged = bandit("bandit-test-merge");
    expect(inFile(merged, "tests/e2e/test_volume_page.py").map((f) => f.ruleId)).toContain("B108");
    expect(filed(merged, "tests/e2e/test_volume_page.py")).toEqual([]);
  });
});

describe("bandit under docs/", () => {
  it("files nothing for a one-off script's SQL", () => {
    const merged = bandit("python-issue-filter");
    expect(inFile(merged, "docs/planning/sweep.py").map((f) => f.ruleId)).toEqual(["B608"]);
    expect(filed(merged, "docs/planning/sweep.py")).toEqual([]);
  });
});

describe("bandit's B101 (assert) in production code", () => {
  it("is not filed on its own", () => {
    expect(filed(bandit("bandit-asserts"), "parsers/irs_wage_income.py")).toEqual([]);
    expect(filed(bandit("bandit-test-merge"), "server/app/volumes.py")).toEqual([]);
    expect(filed(bandit("python-issue-filter"), "app/narrow.py")).toEqual([]);
  });

  it("is a finding of its own, so it neither rides along on nor rates the file's issue", () => {
    const merged = bandit("python-issue-filter");
    const asserts = inFile(merged, "app/fetch.py").filter((f) => f.ruleId === "B101");
    expect(asserts).toHaveLength(1);
    expect(issueCategory(asserts[0])).toBeNull();

    const [issue] = filed(merged, "app/fetch.py");
    expect(filed(merged, "app/fetch.py")).toHaveLength(1);
    expect(issue.ruleId.split("+").sort()).toEqual(["B310", "B404", "B603", "B607"]);
    // B310 (bandit MEDIUM/HIGH) is the worst member and rates it.
    expect([issue.severity, issue.confidence]).toEqual(["high", "high"]);
    expect(issue.message).toMatch(/^Audit url open for permitted schemes/);
  });

  it("leaves the file's fingerprint to its other findings, so an open issue is updated in place", () => {
    const [issue] = filed(bandit("python-issue-filter"), "app/fetch.py");
    expect(issue.fingerprint).toBe(computeFingerprint("bandit|app/fetch.py"));
  });
});

describe("bandit's severity", () => {
  it("is never critical: HIGH files as high", () => {
    const merged = bandit("python-issue-filter");
    const [md5] = filed(merged, "app/digest.py");
    const [shell] = filed(merged, "app/shell.py");
    expect(md5.ruleId).toBe("B324");
    expect(shell.ruleId.split("+").sort()).toEqual(["B404", "B602"]);
    expect([md5.severity, shell.severity]).toEqual(["high", "high"]);
    expect(merged.some((f) => f.severity === "critical")).toBe(false);
  });
});

describe("opengrep's audit rules", () => {
  const merged = merge(parseOpengrepOutput(fixture("python-issue-filter", "opengrep.json")));

  it("are not filed", () => {
    for (const name of ["app/shell.py", "app/fetch.py", "docs/planning/sweep.py"]) {
      expect(inFile(merged, name).every((f) => f.ruleId.split(".").includes("audit")), name).toBe(true);
      expect(filed(merged, name), name).toEqual([]);
    }
  });

  it("leave its other rules filed", () => {
    const [md5] = filed(merged, "app/digest.py");
    expect(md5.ruleId).toBe("python.lang.security.insecure-hash-algorithm-md5");
    expect(issueCategory(md5)).toBe("security");
  });
});

describe("a file whose findings are all unfiled", () => {
  it("keeps the file's fingerprint, so an open issue for it closes as out of scope, not resolved", () => {
    const merged = bandit("python-issue-filter");
    const [asserts] = inFile(merged, "app/narrow.py");
    expect(asserts.fingerprint).toBe(computeFingerprint("bandit|app/narrow.py"));
    const opengrep = merge(parseOpengrepOutput(fixture("python-issue-filter", "opengrep.json")));
    const [shell] = inFile(opengrep, "app/shell.py");
    expect(inFile(opengrep, "app/shell.py")).toHaveLength(1);
    expect(shell.fingerprint).toBe(computeFingerprint("opengrep|app/shell.py"));
  });
});
