/**
 * `trunk init -n` enables the newest eslint, prettier and stylelint, and trunk
 * runs them against the repo's own config and plugins. On 2026-12-06
 * hadoku-housemodel pinned eslint ^9.39.1 with eslint-plugin-react 7.37.5, and
 * trunk's eslint 10.16.0 crashed on all 21 files it linted ("eslint gave no
 * readable report"); pinned to the repo's 9.39.5 it linted them clean.
 *
 * tests/fixtures/trunk-init.yaml is what `trunk init -n` (cli 1.29.0, plugins
 * v1.11.0) wrote into a pnpm repo on 2026-12-04.
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  alignTrunkToRepo,
  installedPackageVersion,
  trunkExcludeFilter,
} from "../src/tools/trunk-config.js";

const initYaml = readFileSync(
  join(import.meta.dirname, "fixtures", "trunk-init.yaml"),
  "utf-8",
);

const versions =
  (installed: Record<string, string>) =>
  (pkg: string): string | null =>
    installed[pkg] ?? null;

describe("trunk linters a repo installs itself run at the repo's version", () => {
  it("moves eslint, prettier and stylelint to what the repo installed", () => {
    const { yaml, pinned } = alignTrunkToRepo(
      initYaml,
      versions({ eslint: "9.39.5", prettier: "3.9.6", stylelint: "17.14.1" }),
    );
    expect(pinned).toEqual([
      "eslint 10.16.0 -> 9.39.5",
      "prettier 3.10.2 -> 3.9.6",
      "stylelint 18.2.0 -> 17.14.1",
    ]);
    expect(yaml).toContain("    - eslint@9.39.5\n");
    expect(yaml).toContain("    - prettier@3.9.6\n");
    expect(yaml).toContain("    - stylelint@17.14.1\n");
    // Nothing else in the config moves.
    const changed = yaml
      .split("\n")
      .filter((line, i) => line !== initYaml.split("\n")[i]);
    expect(changed).toHaveLength(3);
    // The grype filter still reads the rewritten config.
    expect(trunkExcludeFilter(yaml)).toBe("--filter=-grype");
  });

  it("leaves a linter the repo does not install at trunk's choice", () => {
    const { yaml, pinned } = alignTrunkToRepo(
      initYaml,
      versions({ eslint: "9.39.5" }),
    );
    expect(pinned).toEqual(["eslint 10.16.0 -> 9.39.5"]);
    expect(yaml).toContain("    - prettier@3.10.2\n");
  });

  it("changes nothing for a repo with no node_modules", () => {
    expect(alignTrunkToRepo(initYaml, versions({}))).toEqual({
      yaml: initYaml,
      pinned: [],
    });
  });

  it("does not report a linter already at the repo's version", () => {
    expect(
      alignTrunkToRepo(initYaml, versions({ eslint: "10.16.0" })).pinned,
    ).toEqual([]);
  });

  it("only touches lint.enabled, keeping a trailing comment", () => {
    const config = [
      "runtimes:",
      "  enabled:",
      "    - eslint@1.0.0",
      "lint:",
      "  enabled:",
      "    - eslint@10.16.0 # newest",
      "  disabled:",
      "    - prettier",
    ].join("\n");
    const { yaml, pinned } = alignTrunkToRepo(
      config,
      versions({ eslint: "9.39.5", prettier: "3.9.6" }),
    );
    expect(pinned).toEqual(["eslint 10.16.0 -> 9.39.5"]);
    expect(yaml.split("\n")).toEqual([
      "runtimes:",
      "  enabled:",
      "    - eslint@1.0.0",
      "lint:",
      "  enabled:",
      "    - eslint@9.39.5 # newest",
      "  disabled:",
      "    - prettier",
    ]);
  });
});

describe("installedPackageVersion", () => {
  const repo = () => mkdtempSync(join(tmpdir(), "vibecheck-repo-"));
  const install = (root: string, pkg: string, manifest: object) => {
    mkdirSync(join(root, "node_modules", pkg), { recursive: true });
    writeFileSync(
      join(root, "node_modules", pkg, "package.json"),
      JSON.stringify(manifest),
    );
  };

  it("reads the version from node_modules/<pkg>/package.json", () => {
    const root = repo();
    install(root, "eslint", { name: "eslint", version: "9.39.5" });
    expect(installedPackageVersion(root, "eslint")).toBe("9.39.5");
  });

  it("is null when the package is not installed", () => {
    expect(installedPackageVersion(repo(), "eslint")).toBeNull();
  });

  it("is null for a version that is not a release number", () => {
    const root = repo();
    install(root, "eslint", { name: "eslint", version: "workspace:*" });
    expect(installedPackageVersion(root, "eslint")).toBeNull();
  });
});
