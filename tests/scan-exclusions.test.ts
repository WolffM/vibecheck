/**
 * The scanners that file vibeCheck issues honour the repo's `audit.exclude`.
 *
 * hadoku-conjure has excluded its vendored ComfyUI tree since 2026-08-13, but
 * only the audit lanes read the list: the scan still filed bandit, jscpd,
 * vulture, checkov and opengrep findings under those prefixes (14 more on
 * 2026-12-06, e.g. conjure#102 in backend/custom_nodes/comfyui_controlnet_aux),
 * and every re-vendor gave them new fingerprints (#659).
 *
 * The findings are bandit 1.9.4's real report for one housemodel file.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Finding, VibeCopConfig } from "../src/core/types.js";
import { parseBanditOutput } from "../src/parsers/index.js";
import { executeTools, type ToolDefinition } from "../src/tools/tool-registry.js";

const bandit = (): Finding[] =>
  parseBanditOutput(
    JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "trunk-vs-bandit", "bandit.json"), "utf-8")),
  );

function scan(run: () => Finding[], config: VibeCopConfig): Finding[] {
  const tool = {
    name: "bandit",
    displayName: "Bandit (Python Security)",
    defaultCadence: "weekly",
    detector: () => true,
    run,
    configKey: "bandit",
  } as ToolDefinition;
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    return executeTools([tool], "/repo", config).findings;
  } finally {
    log.mockRestore();
  }
}

const excluding = (...exclude: string[]): VibeCopConfig => ({ version: 1, audit: { exclude } });

describe("audit.exclude in the scan", () => {
  it("the fixture's findings all sit in server/housemodel", () => {
    const findings = scan(bandit, { version: 1 });
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.every((f) => f.locations.every((l) => l.path.startsWith("server/housemodel/")))).toBe(true);
  });

  it("drops every finding under an excluded directory prefix", () => {
    expect(scan(bandit, excluding("server/housemodel"))).toEqual([]);
  });

  it("normalizes the prefix the way the audit does (./, trailing /)", () => {
    expect(scan(bandit, excluding("./server/housemodel/"))).toEqual([]);
  });

  it("drops a finding in an excluded file", () => {
    expect(scan(bandit, excluding("server/housemodel/analysis/__init__.py"))).toEqual([]);
  });

  it("matches whole path segments only", () => {
    const all = scan(bandit, { version: 1 }).length;
    expect(scan(bandit, excluding("server/house")).length).toBe(all);
  });

  it("keeps the other locations of a finding that only partly falls under one", () => {
    const [first] = bandit();
    const ownCopy = { ...first.locations[0], path: "backend/pipeline/mesh.py" };
    const findings = scan(() => [{ ...first, locations: [ownCopy, ...first.locations] }], excluding("server/housemodel"));
    expect(findings).toHaveLength(1);
    expect(findings[0].locations.map((l) => l.path)).toEqual(["backend/pipeline/mesh.py"]);
  });
});
