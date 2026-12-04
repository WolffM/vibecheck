/**
 * Trunk lists a linter run that failed under `taskFailures`, apart from its
 * issues. vibeCheck read only the issues, so a failed linter looked clean.
 *
 * The fixture is trunk 1.29.0's real `check --all --output=json` on
 * hadoku-housemodel (issues trimmed to two), with the first lines of the
 * detail files its failures point to.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { TrunkOutput } from "../src/parsers/index.js";
import {
  noteTrunkTaskFailures,
  trunkLinterSummary,
  trunkTaskFailuresThisRun,
} from "../src/tools/tool-runners.js";

const root = join(import.meta.dirname, "fixtures", "trunk-housemodel");
const output = JSON.parse(readFileSync(join(root, "check.json"), "utf-8")) as TrunkOutput;

describe("a trunk linter run that failed", () => {
  it("is recorded per linter, with trunk's own reason", () => {
    noteTrunkTaskFailures(output, root);
    const failed = trunkTaskFailuresThisRun();
    expect(failed.get("eslint")).toMatch(/^trunk's eslint failed on 27 run\(s\), first \S+: eslint exited with exit_code=2$/);
    expect(failed.get("stylelint")).toMatch(/failed on 2 run\(s\).*stylelint exited with exit_code=1$/);
    expect(failed.has("bandit")).toBe(false);
  });

  it("says so when trunk's detail file is gone", () => {
    noteTrunkTaskFailures({ issues: [], taskFailures: [{ name: "yamllint", message: "a.yml", detailPath: ".trunk/out/gone.yaml" }] }, root);
    expect(trunkTaskFailuresThisRun().get("yamllint")).toContain("detail file .trunk/out/gone.yaml is missing");
  });

  it("is named in the one summary line, beside every linter that ran", () => {
    expect(trunkLinterSummary(output)).toBe(
      "  Trunk linters: 20 ran (actionlint, bandit, black, checkov, eslint, git-diff-check, grype, isort, markdownlint, osv-scanner, oxlint, pinact, prettier, ruff, shellcheck, shfmt, stylelint, taplo, trufflehog, yamllint), 2 failed: eslint, stylelint",
    );
    expect(trunkLinterSummary({ issues: [], lintActions: [{ linter: "bandit" }, { linter: "bandit" }] })).toBe(
      "  Trunk linters: 1 ran (bandit), 0 failed",
    );
  });
});
