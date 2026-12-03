/**
 * dependency-cruiser looks for import cycles in the repo's own code.
 *
 * On 2026-12-02 hadoku-cardtable's scan crashed it: Node ran out of its ~2 GB
 * heap on claw-2 (exit 134). With no config of its own, the runner let it
 * follow imports into node_modules. Locally that walked 5,540 modules, 4,516
 * of them under packages/x/node_modules, and not ONE of cardtable's own
 * .ts files: the globally installed depcruise could not load typescript, so
 * it read .js only. action.yml now installs typescript beside it, and the
 * runner no longer follows node_modules.
 *
 * The cruiser here is this repo's own (a devDependency, with typescript
 * resolvable), run for real on a fixture.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runDependencyCruiser } from "../src/tools/runners/typescript.js";

const root = mkdtempSync(join(tmpdir(), "vibecheck-depcruise-"));
const PATH = process.env.PATH;
afterAll(() => {
  process.env.PATH = PATH;
  rmSync(root, { recursive: true, force: true });
});

function file(rel: string, text: string) {
  const p = join(root, rel);
  mkdirSync(join(p, ".."), { recursive: true });
  writeFileSync(p, text);
}

// The repo's own cycle, in TypeScript: the one finding that should exist.
file(
  "package.json",
  '{"name":"demo","version":"0.0.0","dependencies":{"dep":"1.0.0"}}\n',
);
file(
  "src/a.ts",
  'import { b } from "./b";\nimport "dep";\nexport const a = () => b();\n',
);
file("src/b.ts", 'import { a } from "./a";\nexport const b = () => a();\n');
// A cycle inside a dependency: not the repo's code, so never a finding.
file(
  "node_modules/dep/package.json",
  '{"name":"dep","version":"1.0.0","main":"index.js"}\n',
);
file("node_modules/dep/index.js", 'require("./x.js");\nmodule.exports = 1;\n');
file("node_modules/dep/x.js", 'require("./index.js");\n');

// Two real depcruise processes (the version probe, then the cruise), each
// loading typescript. 0.5-1.7 s on most hosts; 8.1 s on claw-1 on 2026-12-03,
// past vitest's 5 s unit-test default (CI run 47167492247).
describe("dependency-cruiser with no config of the repo's own", { timeout: 60_000 }, () => {
  it("finds the cycle in the repo's TypeScript and none inside node_modules", () => {
    process.env.PATH = `${resolve("node_modules/.bin")}:${PATH}`;
    const findings = runDependencyCruiser(root);
    const where = findings.map((f) => `${f.locations[0]?.path} ${f.message}`);
    expect(
      where.some((w) => w.startsWith("src/a.ts") || w.startsWith("src/b.ts")),
    ).toBe(true);
    expect(where.filter((w) => w.includes("node_modules"))).toEqual([]);
  });
});

describe("a dependency-cruiser crash", () => {
  it("is recorded under the name its issues carry, so they stay open", async () => {
    const { crashedToolsThisRun, runTool } =
      await import("../src/tools/tool-utils.js");
    runTool("sh", ["-c", "'echo ran; kill -ABRT $$'"], {
      cwd: process.cwd(),
      tool: "dependency-cruiser",
    });
    expect(crashedToolsThisRun().get("dependency-cruiser")).toMatch(
      /134|SIGABRT/,
    );
    expect(crashedToolsThisRun().has("sh")).toBe(false);
  });
});
