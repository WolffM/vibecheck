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
import { describe, expect, it, vi } from "vitest";
import type { TrunkOutput } from "../src/parsers/index.js";
import { noteTrunkTaskFailures } from "../src/tools/tool-runners.js";
import { toolsWithoutResultsThisRun } from "../src/tools/tool-utils.js";

const root = join(import.meta.dirname, "fixtures", "trunk-housemodel");
const output = JSON.parse(readFileSync(join(root, "check.json"), "utf-8")) as TrunkOutput;

describe("a trunk linter run that failed", () => {
  it("is recorded per linter, with trunk's own reason, and warned about", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    noteTrunkTaskFailures(output, root);
    const missing = toolsWithoutResultsThisRun();
    expect(missing.get("eslint")).toMatch(/^trunk's eslint failed on 27 run\(s\), first \S+: eslint exited with exit_code=2$/);
    expect(missing.get("stylelint")).toMatch(/failed on 2 run\(s\).*stylelint exited with exit_code=1$/);
    expect(missing.has("bandit")).toBe(false);
    expect(warn.mock.calls.map((c) => String(c[0])).filter((m) => m.startsWith("::warning::"))).toHaveLength(2);
    warn.mockRestore();
  });

  it("says so when trunk's detail file is gone", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    noteTrunkTaskFailures({ issues: [], taskFailures: [{ name: "yamllint", message: "a.yml", detailPath: ".trunk/out/gone.yaml" }] }, root);
    expect(toolsWithoutResultsThisRun().get("yamllint")).toContain("detail file .trunk/out/gone.yaml is missing");
    warn.mockRestore();
  });
});
