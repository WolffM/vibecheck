/**
 * Which tools a scan runs.
 *
 * On 2026-12-03 every scan of a Python-only repo (hadoku-market,
 * hadoku-promptsmith, hadoku-games-host, hadoku-game-servers) ran knip, which
 * stopped with "ERROR: Unable to find package.json" and raised vibeCheck's
 * "no readable report" warning. Detection had said "Languages: python", but a
 * tool's default cadence ("weekly") won without asking its detector, so every
 * tool ran on every repo: tsc, eslint, knip and dependency-cruiser on Python,
 * the Python and Java tools on TypeScript.
 *
 * Detection then had to see the whole repo before it could gate anything:
 * it looked only one level into a few directories, and called
 * hadoku-housemodel (Python under server/housemodel/) and hadoku-cardtable
 * (Python under scripts/sfx/) TypeScript-only, while bandit held 8 and 15
 * open issues there.
 *
 * The repos here are real git repositories in that shape.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { loadVibeCopConfig, shouldRunTool } from "../src/core/config-loader.js";
import { detectRepo } from "../src/core/repo-detect.js";
import type { RepoProfile } from "../src/core/types.js";
import { getToolsToRun } from "../src/tools/tool-registry.js";

const base = mkdtempSync(join(tmpdir(), "vibecheck-selection-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));

function repo(name: string, files: Record<string, string>, git = true): string {
  const root = join(base, name);
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  }
  if (git) {
    execFileSync("git", ["init", "-q"], { cwd: root });
    execFileSync("git", ["add", "-A"], { cwd: root });
  }
  return root;
}

async function toolsFor(root: string): Promise<string[]> {
  const profile = await detectRepo(root);
  return getToolsToRun(profile, "weekly", loadVibeCopConfig(root)).map((t) => t.name);
}

describe("a tool's cadence says when it runs, its detector whether it applies", () => {
  const profile = {} as RepoProfile;

  it("a due cadence still asks the detector", () => {
    expect(shouldRunTool("weekly", profile, "weekly", () => false)).toBe(false);
    expect(shouldRunTool("weekly", profile, "weekly", () => true)).toBe(true);
  });

  it("a cadence that is not due does not run, whatever the detector says", () => {
    expect(shouldRunTool("monthly", profile, "weekly", () => true)).toBe(false);
  });

  it("enabled: true runs without asking", () => {
    expect(shouldRunTool(true, profile, "weekly", () => false)).toBe(true);
  });
});

describe("tools for the repo in front of them", () => {
  it("a Python-only repo runs no JavaScript tools (hadoku-market's shape)", async () => {
    const root = repo("market", {
      "pyproject.toml": "[project]\nname = 'market'\n",
      "market/app.py": "print('hi')\n",
      ".github/workflows/x.yml": "on: push\n",
    });
    const tools = await toolsFor(root);
    for (const js of ["knip", "dependency-cruiser", "tsc", "eslint"]) expect(tools).not.toContain(js);
    expect(tools).toEqual(expect.arrayContaining(["ruff", "bandit"]));
  });

  it("Python deep in a TypeScript repo is still Python (hadoku-housemodel's shape)", async () => {
    const root = repo("housemodel", {
      "package.json": JSON.stringify({ devDependencies: { typescript: "5.9.3" } }),
      "tsconfig.json": "{}",
      "src/index.ts": "export const x = 1;\n",
      "server/housemodel/ingest/parsers/names.py": "import urllib.request\n",
    });
    const profile = await detectRepo(root);
    expect(profile.languages).toEqual(expect.arrayContaining(["typescript", "python"]));
    expect(await toolsFor(root)).toEqual(expect.arrayContaining(["knip", "bandit"]));
  });

  it("a TypeScript repo runs no Python or Java tools", async () => {
    const root = repo("tsonly", {
      "package.json": JSON.stringify({ devDependencies: { typescript: "5.9.3" } }),
      "src/index.ts": "export const x = 1;\n",
    });
    const tools = await toolsFor(root);
    for (const other of ["ruff", "bandit", "pmd", "clippy"]) expect(tools).not.toContain(other);
  });

  it("an ignored or vendored file is not the repo's language", async () => {
    const root = repo("vendored", {
      "package.json": "{}",
      ".gitignore": "scratch/\n",
      "scratch/notes.py": "x = 1\n",
      "node_modules/dep/build.py": "x = 1\n",
    });
    expect((await detectRepo(root)).languages).not.toContain("python");
  });

  it("outside git, the walk skips build and vendored directories", async () => {
    const root = repo(
      "nogit",
      {
        "package.json": "{}",
        "node_modules/dep/build.py": "x = 1\n",
        "tools/gen/Main.java": "class Main {}\n",
      },
      false,
    );
    const { languages } = await detectRepo(root);
    expect(languages).not.toContain("python");
    expect(languages).toContain("java");
  });
});
