/**
 * A linter vibeCheck runs itself and trunk also runs: one source wins.
 *
 * On 2026-12-04 three hadoku-housemodel scans of one commit filed, closed and
 * refiled 20 bandit issues. Both copies of a bandit finding share a
 * fingerprint, the first one in wins, and trunk runs first, but trunk's JSON
 * has no bandit confidence: trunk's B608 came out medium/medium, bandit's own
 * report says MEDIUM/LOW. Trunk ran bandit on claw-2 and hokon and not on
 * claw-1, so the issue thresholds saw a different rating depending on the
 * runner.
 *
 * The fixtures are real: trunk 1.29.0's issues for one housemodel file (plus
 * one yamllint issue), and bandit 1.9.4's own JSON for that file.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Finding } from "../src/core/types.js";
import { parseBanditOutput, parseTrunkOutput } from "../src/parsers/index.js";
import { executeTools, type ToolDefinition } from "../src/tools/tool-registry.js";
import { noteToolUnreadable } from "../src/tools/tool-utils.js";

const dir = join(import.meta.dirname, "fixtures", "trunk-vs-bandit");
const fromTrunk = () => parseTrunkOutput(JSON.parse(readFileSync(join(dir, "trunk.json"), "utf-8")));
const fromBandit = () => parseBanditOutput(JSON.parse(readFileSync(join(dir, "bandit.json"), "utf-8")));

function tool(name: string, displayName: string, run: () => Finding[]): ToolDefinition {
  return { name, displayName, defaultCadence: "weekly", detector: () => true, run, configKey: name } as ToolDefinition;
}

function scan(bandit: () => Finding[]): Finding[] {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    return executeTools(
      [tool("trunk", "Trunk", fromTrunk), tool("bandit", "Bandit (Python Security)", bandit)],
      "/repo",
      { version: 1 },
    ).findings;
  } finally {
    log.mockRestore();
    warn.mockRestore();
  }
}

describe("trunk's copy of a linter vibeCheck ran itself", () => {
  it("is dropped: bandit's own rating is the one that reaches the issue thresholds", () => {
    const findings = scan(fromBandit);
    const b608 = findings.filter((f) => f.ruleId === "B608");
    expect(b608).toHaveLength(1);
    expect(b608[0].labels).not.toContain("via:trunk");
    expect(b608[0].confidence).toBe("low");
  });

  it("leaves trunk's other linters alone", () => {
    expect(scan(fromBandit).some((f) => f.tool === "yamllint" && f.labels.includes("via:trunk"))).toBe(true);
  });

  it("is kept when the direct run gave no readable report", () => {
    const findings = scan(() => {
      noteToolUnreadable("bandit", undefined, "test: output is not JSON");
      return [];
    });
    const b608 = findings.filter((f) => f.ruleId === "B608");
    expect(b608).toHaveLength(1);
    expect(b608[0].labels).toContain("via:trunk");
  });
});
