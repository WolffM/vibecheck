/**
 * The tools vibeCheck pins are the ones that run (#592).
 *
 * On 2026-12-03 a scan's depcruise was the action's devDependency 17.3.6, not
 * the 18.9.0 action.yml installed, because of PATH order. Its jscpd was
 * whatever the runner's npx cache held. No log line said which. Here decoys
 * stand first on PATH for every name a lookup could find (depcruise, knip,
 * jscpd, npx) and leave a mark if they run. The real pinned tools run on a
 * fixture.
 *
 * knip is only probed for its version (`--version` loads no native module):
 * its scan needs AVX2, and this suite runs on runners without it.
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  bundledTool,
  versionOf,
  type BundledTool,
} from "../src/tools/bundled-tools.js";
import {
  runDependencyCruiser,
  runJscpd,
} from "../src/tools/runners/typescript.js";
import { isToolAvailable } from "../src/tools/tool-utils.js";

const pins = (
  JSON.parse(readFileSync("package.json", "utf-8")) as {
    dependencies: Record<string, string>;
  }
).dependencies;
const BUNDLED: BundledTool[] = ["dependency-cruiser", "jscpd", "knip", "typescript"];

const root = mkdtempSync(join(tmpdir(), "vibecheck-bundled-"));
const decoys = join(root, ".decoys");
const marks = join(root, ".marks");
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

file("package.json", '{"name":"demo","version":"0.0.0"}\n');
file("src/a.ts", 'import { b } from "./b";\nexport const a = () => b();\n');
file("src/b.ts", 'import { a } from "./a";\nexport const b = () => a();\n');
const block = Array.from(
  { length: 12 },
  (_, i) => `  total = total + values[${i}] * ${i + 3} - offset;`,
).join("\n");
for (const name of ["one", "two"]) {
  file(
    `src/${name}.ts`,
    `export function ${name}(values: number[], offset: number) {\n  let total = 0;\n${block}\n  return total;\n}\n`,
  );
}
mkdirSync(marks);
for (const name of ["depcruise", "knip", "jscpd", "npx"]) {
  file(`.decoys/${name}`, `#!/bin/sh\ntouch ${join(marks, name)}\necho 0.0.0\n`);
  chmodSync(join(decoys, name), 0o755);
}

describe("the bundled tools", { timeout: 60_000 }, () => {
  it("run the pinned copy, not what PATH or npx would find, and the log names each version", () => {
    process.env.PATH = `${decoys}:${PATH}`;
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const cycles = runDependencyCruiser(root);
      const clones = runJscpd(root);
      const knip = bundledTool("knip");

      expect(cycles.length).toBeGreaterThan(0);
      expect(clones.length).toBeGreaterThan(0);
      expect(knip.version).toBe(pins.knip);
      for (const name of ["depcruise", "knip", "jscpd", "npx"]) {
        expect(existsSync(join(marks, name)), `${name} decoy ran`).toBe(false);
      }

      const lines = log.mock.calls.map((c) => String(c[0])).join("\n");
      const bin = resolve("node_modules/.bin");
      expect(lines).toContain(
        `dependency-cruiser ${pins["dependency-cruiser"]} at ${join(bin, "depcruise")}`,
      );
      expect(lines).toContain(`jscpd ${pins.jscpd} at ${join(bin, "jscpd")}`);
      expect(lines).toContain(`knip ${pins.knip} at ${join(bin, "knip")}`);
      expect(warn.mock.calls.map((c) => String(c[0])).join("\n")).not.toMatch(
        /vibeCheck pins/,
      );
    } finally {
      process.env.PATH = PATH;
      log.mockRestore();
      warn.mockRestore();
    }
  });

  it("are pinned to one exact version each, and each bin reports it", () => {
    for (const tool of BUNDLED) {
      expect(versionOf(pins[tool]), `${tool}'s pin`).toBe(pins[tool]);
      expect(bundledTool(tool).version, tool).toBe(pins[tool]);
    }
  });

  it("warn when the copy that runs is not the pin", () => {
    const bin = join(root, ".other");
    mkdirSync(bin);
    writeFileSync(join(bin, "jscpd"), "#!/bin/sh\necho 3.0.0\n");
    chmodSync(join(bin, "jscpd"), 0o755);
    process.env.VIBECHECK_TOOL_BIN_DIR = bin;
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(bundledTool("jscpd").version).toBe("3.0.0");
      expect(String(warn.mock.calls[0]?.[0])).toMatch(
        new RegExp(`^::warning::jscpd at .* reports 3\\.0\\.0, but vibeCheck pins ${pins.jscpd.replace(/\./g, "\\.")}`),
      );
    } finally {
      delete process.env.VIBECHECK_TOOL_BIN_DIR;
      log.mockRestore();
      warn.mockRestore();
    }
  });
});

describe("a tool found on PATH", () => {
  it("is named in the log with its version (past a banner, as pmd prints) and where it resolved, once", () => {
    const bin = join(root, ".path-tool");
    mkdirSync(bin);
    writeFileSync(join(bin, "vc-demo-tool"), "#!/bin/sh\necho '████  ████'\necho 'vc-demo-tool 1.2.3'\n");
    chmodSync(join(bin, "vc-demo-tool"), 0o755);
    process.env.PATH = `${bin}:${PATH}`;
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(isToolAvailable("vc-demo-tool", false).available).toBe(true);
      expect(isToolAvailable("vc-demo-tool", false).available).toBe(true);
      const lines = log.mock.calls.map((c) => String(c[0]));
      expect(lines).toEqual([
        `  vc-demo-tool: vc-demo-tool 1.2.3 (at ${join(bin, "vc-demo-tool")})`,
      ]);
    } finally {
      process.env.PATH = PATH;
      log.mockRestore();
    }
  });
});
