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
import { trunkExcludeFilter } from "../src/tools/trunk-config.js";

const read = (path: string) =>
  readFileSync(join(import.meta.dirname, "..", path), "utf-8");

describe("trunk linters vibeCheck excludes", () => {
  it("filters grype out where trunk init turned it on", () => {
    expect(trunkExcludeFilter(read("tests/fixtures/trunk-init.yaml"))).toBe(
      "--filter=-grype",
    );
  });

  it("names no linter the config doesn't enable", () => {
    // Trunk answers --filter=-grype in this repo with "[--filter] 'grype' is
    // not a supported linter" and runs nothing.
    expect(trunkExcludeFilter(read(".trunk/trunk.yaml"))).toBeNull();
  });

  it("does not take grype from lists outside lint.enabled", () => {
    const config = [
      "runtimes:",
      "  enabled:",
      "    - grype@1.0.0",
      "lint:",
      "  disabled:",
      "    - grype",
      "  enabled:",
      "  - eslint@9.0.0",
      "  ignore:",
      "    - linters: [grype]",
      "      paths: ['**']",
      "actions:",
      "  enabled:",
      "    - grype",
    ].join("\n");
    expect(trunkExcludeFilter(config)).toBeNull();
  });

  it("reads a bare name and a flow-style enabled list", () => {
    expect(trunkExcludeFilter("lint:\n  enabled:\n    - grype\n")).toBe(
      "--filter=-grype",
    );
    expect(
      trunkExcludeFilter(
        'lint:\n  enabled: [osv-scanner@2.7.1, "grype@0.122.1"]\n',
      ),
    ).toBe("--filter=-grype");
  });
});
