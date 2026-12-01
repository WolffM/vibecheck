/**
 * Which findings become issues. Every finding here comes out of the real
 * parser for its tool, so a parser changing its tool name or ruleId breaks
 * this test rather than silently dropping a category.
 */

import { describe, it, expect } from "vitest";
import { issueCategory, selectIssueFindings } from "../src/github/issue-categories.js";
import { getLabelsForFinding } from "../src/output/issue-formatter.js";
import {
  parseDepcruiseOutput,
  parseJscpdOutput,
  parseKnipOutput,
  parseTrunkOutput,
  parseEslintOutput,
} from "../src/parsers/typescript.js";
import { parseBanditOutput, parseVultureOutput, parseRuffOutput } from "../src/parsers/python.js";
import { parseCargoDenyOutput } from "../src/parsers/rust.js";
import { parseOpengrepOutput } from "../src/parsers/security.js";

type Input<F extends (...args: never[]) => unknown> = Parameters<F>[0];

const knipFile = (file: string, issues: Partial<Input<typeof parseKnipOutput>["issues"][number]>) => ({
  file,
  dependencies: [],
  devDependencies: [],
  optionalPeerDependencies: [],
  unlisted: [],
  binaries: [],
  unresolved: [],
  exports: [],
  types: [],
  enumMembers: {},
  duplicates: [],
  catalog: [],
  ...issues,
});

function trunk(linter: string, code: string) {
  return parseTrunkOutput({
    issues: [{ file: "a.ts", line: 1, column: 1, message: "m", code, linter, level: "high" }],
  })[0];
}

describe("issueCategory", () => {
  it("files security, secrets, dependency and workflow findings", () => {
    const opengrep = parseOpengrepOutput({
      results: [
        {
          check_id: "javascript.lang.security.detect-child-process",
          path: "a.js",
          start: { line: 1, col: 1 },
          end: { line: 1, col: 9 },
          extra: { message: "child_process with input", severity: "ERROR", metadata: {} },
        },
      ],
    } satisfies Input<typeof parseOpengrepOutput>)[0];
    expect(issueCategory(opengrep)).toBe("security");

    const bandit = parseBanditOutput({
      errors: [],
      generated_at: "2026-12-01T00:00:00Z",
      metrics: {},
      results: [
        {
          code: "subprocess.Popen(cmd, shell=True)",
          col_offset: 0,
          end_col_offset: 33,
          filename: "a.py",
          issue_confidence: "HIGH",
          issue_severity: "HIGH",
          issue_cwe: { id: 78, link: "https://cwe.mitre.org/data/definitions/78.html" },
          issue_text: "subprocess call with shell=True identified, security issue.",
          line_number: 3,
          line_range: [3],
          more_info: "https://bandit.readthedocs.io/en/latest/plugins/b602_subprocess_popen_with_shell_equals_true.html",
          test_id: "B602",
          test_name: "subprocess_popen_with_shell_equals_true",
        },
      ],
    } satisfies Input<typeof parseBanditOutput>)[0];
    expect(issueCategory(bandit)).toBe("security");

    expect(issueCategory(trunk("gitleaks", "generic-api-key"))).toBe("secrets");
    expect(issueCategory(trunk("trufflehog", "AWS"))).toBe("secrets");
    expect(issueCategory(trunk("osv-scanner", "GHSA-w7fw-mjwx-w883"))).toBe("vulnerable-deps");
    expect(issueCategory(trunk("checkov", "CKV2_GHA_1"))).toBe("workflow-config");
    expect(issueCategory(trunk("actionlint", "expression"))).toBe("workflow-config");
  });

  it("files dead code, duplicates and cycles", () => {
    const knip = parseKnipOutput({
      files: ["src/orphan.ts"],
      issues: [knipFile("src/a.ts", { exports: [{ name: "unused", line: 4 }] })],
    } satisfies Input<typeof parseKnipOutput>);
    expect(knip.map(issueCategory)).toEqual(["dead-code", "dead-code"]);

    const vulture = parseVultureOutput("app/views.py:42: unused function 'old_dashboard' (60% confidence)");
    expect(issueCategory(vulture[0])).toBe("dead-code");

    const file = (name: string) => ({
      name,
      start: 1,
      end: 12,
      startLoc: { line: 1, column: 0 },
      endLoc: { line: 12, column: 1 },
    });
    const jscpd = parseJscpdOutput({
      duplicates: [{ format: "typescript", lines: 12, tokens: 90, fragment: "x", firstFile: file("a.ts"), secondFile: file("b.ts") }],
      statistics: {
        total: { lines: 100, tokens: 900, sources: 2, clones: 1, duplicatedLines: 12, duplicatedTokens: 90, percentage: 12 },
      },
    } as Input<typeof parseJscpdOutput>)[0];
    expect(issueCategory(jscpd)).toBe("duplicate-code");

    const cruise = parseDepcruiseOutput({
      violations: [
        {
          from: "a.ts",
          to: "b.ts",
          rule: { name: "no-circular", severity: "error" },
          cycle: [{ name: "b.ts", dependencyTypes: ["local"] }],
        },
        { from: "c.ts", to: "c.ts", rule: { name: "no-orphans", severity: "warn" } },
      ],
    } satisfies Input<typeof parseDepcruiseOutput>);
    expect(cruise.map(issueCategory)).toEqual(["circular-imports", null]);
  });

  it("files nothing for style lint, type errors or non-advisory policy", () => {
    expect(issueCategory(trunk("markdownlint", "MD040"))).toBeNull();
    expect(issueCategory(trunk("yamllint", "quoted-strings"))).toBeNull();

    const eslint = parseEslintOutput([
      {
        filePath: "a.ts",
        messages: [{ ruleId: "@typescript-eslint/no-unused-vars", severity: 2, message: "m", line: 1, column: 1 }],
        errorCount: 1,
        warningCount: 0,
      },
    ] satisfies Input<typeof parseEslintOutput>)[0];
    expect(issueCategory(eslint)).toBeNull();

    const ruff = parseRuffOutput([
      {
        code: "E501",
        message: "line too long",
        filename: "a.py",
        location: { row: 1, column: 1 },
        end_location: { row: 1, column: 120 },
      },
    ] as Input<typeof parseRuffOutput>)[0];
    expect(issueCategory(ruff)).toBeNull();

    const unlisted = parseKnipOutput({
      files: [],
      issues: [knipFile("src/a.ts", { unlisted: [{ name: "left-pad" }], duplicates: [{ name: "default" }] })],
    } satisfies Input<typeof parseKnipOutput>);
    expect(unlisted.length).toBe(2);
    expect(unlisted.map(issueCategory)).toEqual(unlisted.map(() => null));

    const deny = parseCargoDenyOutput({
      diagnostics: [
        { type: "error", fields: { message: "license not allowed", code: "rejected", license: "GPL-3.0" } },
        {
          type: "error",
          fields: { message: "vulnerable", advisory: { id: "RUSTSEC-2024-0001", title: "t" } },
        },
      ],
    } satisfies Input<typeof parseCargoDenyOutput>);
    expect(deny.map(issueCategory)).toEqual([null, "vulnerable-deps"]);
  });

  it("labels an issue with its kind", () => {
    const labels = getLabelsForFinding(trunk("gitleaks", "generic-api-key"), "vibeCheck");
    expect(labels).toContain("kind:secrets");
    const style = getLabelsForFinding(trunk("markdownlint", "MD040"), "vibeCheck");
    expect(style.some((l) => l.startsWith("kind:"))).toBe(false);
  });

  it("selects by category before threshold, and remembers what it dropped", () => {
    const secret = trunk("gitleaks", "generic-api-key");
    const style = trunk("markdownlint", "MD040");
    const cycle = parseDepcruiseOutput({
      violations: [
        {
          from: "a.ts",
          to: "b.ts",
          rule: { name: "no-circular", severity: "error" },
          cycle: [{ name: "b.ts", dependencyTypes: ["local"] }],
        },
      ],
    } satisfies Input<typeof parseDepcruiseOutput>)[0];

    const all = selectIssueFindings([secret, style, cycle], {
      severity_threshold: "info",
      confidence_threshold: "low",
    });
    expect(all.selected).toEqual([secret, cycle]);
    expect(all.skippedCategory).toBe(1);
    expect([...all.outOfScope]).toEqual([style.fingerprint]);

    const onlySecrets = selectIssueFindings([secret, style, cycle], {
      categories: ["secrets"],
      severity_threshold: "info",
      confidence_threshold: "low",
    });
    expect(onlySecrets.selected).toEqual([secret]);
    expect(onlySecrets.outOfScope.has(cycle.fingerprint)).toBe(true);

    const strict = selectIssueFindings([secret, cycle], {
      severity_threshold: "critical",
      confidence_threshold: "high",
    });
    expect(strict.selected.length + strict.skippedBelowThreshold).toBe(2);
    expect(strict.skippedCategory).toBe(0);
  });
});
