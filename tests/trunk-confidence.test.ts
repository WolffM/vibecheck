/**
 * A dependency advisory is filed before a lint finding of the same severity
 * (hadoku_site#733): osv-scanner's findings are exact advisory matches, so they
 * are `high` confidence, and max_new_per_run is spent on them first.
 */
import { describe, expect, it } from "vitest";
import { parseTrunkOutput } from "../src/parsers/typescript.js";
import { compareFindingsForSort } from "../src/scoring/index.js";

function trunk(linter: string, code: string, file: string) {
  return parseTrunkOutput({
    issues: [{ file, line: 1, column: 1, message: "m", code, linter, level: "high" }],
  } as Parameters<typeof parseTrunkOutput>[0])[0];
}

describe("trunk confidence", () => {
  it("rates an osv-scanner advisory high and a lint finding medium", () => {
    expect(trunk("osv-scanner", "GHSA-ghv9-86vm-4v8m", "pnpm-lock.yaml").confidence).toBe("high");
    expect(trunk("actionlint", "runner-label", ".github/workflows/ci.yml").confidence).toBe("medium");
  });

  it("sorts the advisory ahead of an equally severe workflow finding that sorts first by path", () => {
    const advisory = trunk("osv-scanner", "GHSA-ghv9-86vm-4v8m", "pnpm-lock.yaml");
    const lint = trunk("actionlint", "runner-label", ".github/workflows/ci.yml");
    expect(advisory.severity).toBe(lint.severity);
    expect([lint, advisory].sort(compareFindingsForSort)[0]).toBe(advisory);
  });
});
