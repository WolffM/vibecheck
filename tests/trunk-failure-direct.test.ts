/**
 * A trunk linter that failed costs findings only when vibeCheck has no other
 * run of it. On claw-1 trunk's bandit, black, isort and yamllint fail on every
 * hadoku-housemodel scan ("Error while executing"), while vibeCheck's own
 * bandit reads all 1786 findings. Counting trunk's failure against bandit
 * there kept every resolved bandit issue open on claw-1, and kept trunk's
 * copy as the source.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import type { Finding } from "../src/core/types.js";
import { parseBanditOutput } from "../src/parsers/index.js";
import { executeTools, type ToolDefinition } from "../src/tools/tool-registry.js";
import { noteTrunkTaskFailures } from "../src/tools/tool-runners.js";
import { toolsWithoutResultsThisRun } from "../src/tools/tool-utils.js";

const dir = join(import.meta.dirname, "fixtures", "trunk-vs-bandit");
const fromBandit = () => parseBanditOutput(JSON.parse(readFileSync(join(dir, "bandit.json"), "utf-8")));

function tool(name: string, displayName: string, run: () => Finding[]): ToolDefinition {
  return { name, displayName, defaultCadence: "weekly", detector: () => true, run, configKey: name } as ToolDefinition;
}

it("trunk's failed bandit does not count against vibeCheck's own bandit run; its failed yamllint does", () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const trunk = () => {
    noteTrunkTaskFailures(
      {
        issues: [],
        taskFailures: [
          { name: "bandit", message: "server/housemodel/__init__.py... (64 files)" },
          { name: "yamllint", message: ".github/workflows/ci.yml" },
        ],
      },
      dir,
    );
    return [];
  };
  const { findings } = executeTools(
    [tool("trunk", "Trunk", trunk), tool("bandit", "Bandit (Python Security)", fromBandit)],
    "/repo",
    { version: 1 },
  );
  const missing = toolsWithoutResultsThisRun();
  const warnings = warn.mock.calls.map((c) => String(c[0]));
  const logs = log.mock.calls.map((c) => String(c[0]));
  log.mockRestore();
  warn.mockRestore();

  expect(missing.has("bandit")).toBe(false);
  expect(findings.some((f) => f.ruleId === "B608")).toBe(true);
  expect(logs.some((l) => l.includes("trunk's bandit failed") && l.includes("vibeCheck's own bandit run stands"))).toBe(true);
  expect(missing.get("yamllint")).toMatch(/^trunk's yamllint failed on 1 run\(s\)/);
  expect(warnings.filter((w) => w.startsWith("::warning::yamllint gave no readable report"))).toHaveLength(1);
});
