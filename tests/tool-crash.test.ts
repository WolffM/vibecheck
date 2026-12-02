/**
 * A tool that crashes reports nothing, which proves nothing resolved. On
 * 2026-12-02 knip died with "Illegal instruction" on claw-5 and claw-10 and
 * vibeCheck logged "Found 0 findings"; a scan like that closes every open
 * dead-code issue as resolved.
 *
 * The crash is real (a shell that sends itself SIGILL through runTool); only
 * GitHub's I/O is replaced.
 */
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { ExistingIssue } from "../src/core/types.js";
import { DEFAULT_CONFIG, type RunContext } from "../src/core/types.js";
import { detectRepo } from "../src/core/repo-detect.js";
import {
  crashedToolsThisRun,
  noteToolCrash,
  runTool,
} from "../src/tools/tool-utils.js";

const gh = vi.hoisted(() => ({
  open: [] as ExistingIssue[],
  closed: [] as number[],
}));

vi.mock("../src/github/github.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/github/github.js")>();
  return {
    ...real,
    ensureLabels: async () => {},
    searchIssuesByLabel: async (
      _o: string,
      _r: string,
      _l: string[],
      state: string,
    ) => (state === "open" ? gh.open : []),
    createIssue: async () => 1,
    updateIssue: async () => {},
    closeIssue: async (_o: string, _r: string, n: number) => {
      gh.closed.push(n);
    },
    withRateLimit: <T>(fn: () => Promise<T>) => fn(),
  };
});

const { processFindings } = await import("../src/github/sarif-to-issues.js");

const issue = (number: number, tool: string): ExistingIssue => ({
  number,
  title: `[vibeCheck] ${tool} finding`,
  body: "",
  state: "open",
  labels: ["vibeCheck", `tool:${tool}`],
  metadata: {
    fingerprint: `sha256:${String(number).repeat(8)}`,
    lastSeenRun: 1,
    consecutiveMisses: 0,
  },
});

describe("a crashed tool", () => {
  it("is recorded when its process dies on a signal, and a clean exit is not", () => {
    runTool("sh", ["-c", "'echo ran; exit 1'"], { cwd: process.cwd() });
    expect(crashedToolsThisRun().has("sh")).toBe(false);

    const r = runTool("sh", ["-c", "'echo ran; kill -ILL $$'"], {
      cwd: process.cwd(),
    });
    expect(r.status === 132 || r.signal === "SIGILL").toBe(true);
    expect(crashedToolsThisRun().get("sh")).toMatch(/132|SIGILL/);
  });

  it("is recorded on the command that crashed, never retried through npx", () => {
    // An npx on PATH that leaves a mark, so a retry is seen rather than inferred.
    const bin = mkdtempSync(join(tmpdir(), "vibecheck-npx-"));
    const mark = join(bin, "npx-ran");
    writeFileSync(join(bin, "npx"), `#!/bin/sh\ntouch ${mark}\n`);
    chmodSync(join(bin, "npx"), 0o755);
    const path = process.env.PATH;
    process.env.PATH = `${bin}:${path}`;
    try {
      const r = runTool("sh", ["-c", "'kill -ILL $$'"], { cwd: process.cwd() });
      expect(r.status === 132 || r.signal === "SIGILL").toBe(true);
      expect(existsSync(mark)).toBe(false);
      expect(crashedToolsThisRun().get("sh")).toMatch(/132|SIGILL/);
    } finally {
      process.env.PATH = path;
      rmSync(bin, { recursive: true, force: true });
    }
  });

  it("keeps its open issues open, while another tool's missing finding still closes", async () => {
    // A real crash recorded under knip's name, as runKnip's spawn records it.
    noteToolCrash(
      "knip",
      runTool("sh", ["-c", "'echo ran; kill -ILL $$'"], { cwd: process.cwd() }),
    );
    expect(crashedToolsThisRun().has("knip")).toBe(true);

    process.env.GITHUB_REPOSITORY = "WolffM/demo";
    gh.open = [issue(11, "knip"), issue(12, "jscpd")];
    const ctx: RunContext = {
      repo: {
        owner: "WolffM",
        name: "demo",
        defaultBranch: "main",
        commit: "0".repeat(40),
      },
      profile: await detectRepo(process.cwd()),
      config: DEFAULT_CONFIG,
      cadence: "weekly",
      runNumber: 2,
      workspacePath: process.cwd(),
      outputDir: ".vibecheck-output",
    };
    await processFindings([], ctx);
    expect(gh.closed).toEqual([12]);
  });
});
