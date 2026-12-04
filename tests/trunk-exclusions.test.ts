/**
 * `trunk init -n` enables grype in any repo with a lockfile, and trunk keeps
 * grype's 3.5 GB vulnerability database in each checkout's own cache, so every
 * scanned repo and runner slot downloaded a copy (11 of them on claw-2,
 * 2026-12-04). vibeCheck runs trunk with grype filtered out.
 *
 * tests/fixtures/trunk-init.yaml is what `trunk init -n` (cli 1.29.0, plugins
 * v1.11.0) wrote into a pnpm repo on 2026-12-04; .trunk/trunk.yaml is this
 * repo's own config, whose plugins (v1.7.4) don't define grype at all.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  trunkEnabledLinters,
  trunkExcludeFilter,
} from "../src/tools/tool-runners.js";

const read = (path: string) =>
  readFileSync(join(import.meta.dirname, "..", path), "utf-8");
const initConfig = read("tests/fixtures/trunk-init.yaml");
const ownConfig = read(".trunk/trunk.yaml");

describe("trunk linters vibeCheck excludes", () => {
  it("reads the linters a trunk init config enables, and nothing else", () => {
    const enabled = trunkEnabledLinters(initConfig);
    expect(enabled).toContain("grype");
    expect(enabled).toContain("osv-scanner");
    expect(enabled).toContain("git-diff-check");
    expect(enabled).toHaveLength(21);
    // runtimes and actions have their own enabled lists
    expect(enabled).not.toContain("node");
    expect(enabled).not.toContain("trunk-upgrade-available");
  });

  it("filters grype out where trunk init turned it on", () => {
    expect(trunkExcludeFilter(initConfig)).toBe("--filter=-grype");
  });

  it("names no linter the config doesn't enable", () => {
    // Trunk answers --filter=-grype in this repo with "[--filter] 'grype' is
    // not a supported linter" and runs nothing.
    expect(trunkEnabledLinters(ownConfig)).not.toContain("grype");
    expect(trunkExcludeFilter(ownConfig)).toBeNull();
  });

  it("does not take grype from lists outside lint.enabled", () => {
    const config = [
      "lint:",
      "  disabled:",
      "    - grype",
      "  enabled:",
      "  - eslint@9.0.0",
      "  ignore:",
      "    - linters: [grype]",
      "      paths: ['**']",
    ].join("\n");
    expect(trunkEnabledLinters(config)).toEqual(["eslint"]);
    expect(trunkExcludeFilter(config)).toBeNull();
  });

  it("reads a flow-style enabled list", () => {
    const config = 'lint:\n  enabled: [osv-scanner@2.7.1, "grype@0.122.1"]\n';
    expect(trunkEnabledLinters(config)).toEqual(["osv-scanner", "grype"]);
    expect(trunkExcludeFilter(config)).toBe("--filter=-grype");
  });
});
