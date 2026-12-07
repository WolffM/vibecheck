/**
 * actionlint only knows GitHub's hosted runner labels, so every fleet label
 * in a `runs-on:` was a runner-label finding (hadoku-dataplatform#66, #69:
 * av1-nvenc, data-peer, ml-cpu). The scan now writes actionlint's
 * self-hosted-runner.labels from fleet-manager's published runner-labels.json.
 *
 * The fixture is that file as fleet-manager main served it on 2026-12-07; the
 * scan itself always fetches the live one.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fleetActionlintConfig, writeFleetActionlintConfig } from "../src/tools/actionlint-config.js";
import { toolsWithoutResultsThisRun } from "../src/tools/tool-utils.js";

const manifest = readFileSync(
  join(import.meta.dirname, "fixtures", "fleet-runner-labels", "runner-labels.json"),
  "utf-8",
);

describe("the actionlint config from fleet-manager's runner labels", () => {
  it("accepts every routable label, the implicit ones, and lane-* as a glob", () => {
    const config = fleetActionlintConfig(manifest);
    if ("error" in config) throw new Error(config.error);
    const labels = [...config.yaml.matchAll(/^ {4}- "(.+)"$/gm)].map((m) => m[1]);
    for (const label of ["av1-nvenc", "data-peer", "ml-cpu", "self-hosted", "Linux", "X64", "lane-*"]) {
      expect(labels).toContain(label);
    }
    expect(config.yaml).toMatch(/^self-hosted-runner:\n {2}labels:\n/m);
  });

  it("refuses a manifest without the lists it needs", () => {
    expect(fleetActionlintConfig("<html>rate limited</html>")).toHaveProperty("error");
    expect(fleetActionlintConfig('{"labels": []}')).toHaveProperty("error");
    expect(fleetActionlintConfig('{"labels": ["a: b"], "implicit": [], "patterns": []}')).toHaveProperty("error");
  });
});

describe("writing it for a scan", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "vibecheck-actionlint-"));
    mkdirSync(join(root, ".github", "workflows"), { recursive: true });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("writes .github/actionlint.yaml for the scan and takes it away afterwards", () => {
    const setup = writeFleetActionlintConfig(root, () => ({ body: manifest }));
    const path = join(root, ".github", "actionlint.yaml");
    expect(readFileSync(path, "utf-8")).toContain('    - "av1-nvenc"');
    expect(setup.labelsUnknown).toBe(false);
    setup.cleanup();
    expect(existsSync(path)).toBe(false);
  });

  it("leaves a repo's own actionlint config as it is", () => {
    const own = join(root, ".github", "actionlint.yml");
    writeFileSync(own, "self-hosted-runner:\n  labels: [mine]\n");
    const setup = writeFleetActionlintConfig(root, () => {
      throw new Error("no fetch for a repo with its own config");
    });
    setup.cleanup();
    expect(readFileSync(own, "utf-8")).toBe("self-hosted-runner:\n  labels: [mine]\n");
    expect(existsSync(join(root, ".github", "actionlint.yaml"))).toBe(false);
  });

  it("writes nothing in a repo without workflows", () => {
    rmSync(join(root, ".github"), { recursive: true });
    writeFleetActionlintConfig(root, () => ({ body: manifest }));
    expect(existsSync(join(root, ".github"))).toBe(false);
  });

  it("without the labels, says runner-label findings prove nothing and keeps actionlint's issues open", () => {
    const setup = writeFleetActionlintConfig(root, () => ({ error: "fetching runner-labels.json failed: status=22" }));
    expect(setup.labelsUnknown).toBe(true);
    expect(existsSync(join(root, ".github", "actionlint.yaml"))).toBe(false);
    expect(toolsWithoutResultsThisRun().get("actionlint")).toContain("status=22");
  });
});
