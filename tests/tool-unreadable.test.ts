/**
 * A tool that runs but prints no report proves nothing resolved. On
 * 2026-12-02 hadoku-cardtable's knip logged "Found 0 findings" and nothing
 * else, while knip on a fresh checkout printed a JSON report with findings.
 *
 * knip here is a real executable (a shell script standing in for the bundled
 * knip, through bundled-tools' VIBECHECK_TOOL_BIN_DIR); only GitHub's I/O is
 * replaced.
 */
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExistingIssue } from "../src/core/types.js";
import { DEFAULT_CONFIG, type RunContext } from "../src/core/types.js";
import { detectRepo } from "../src/core/repo-detect.js";
import { runKnip } from "../src/tools/runners/typescript.js";
import {
  crashedToolsThisRun,
  safeParseJson,
  toolsWithoutResultsThisRun,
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

const dirs: string[] = [];
afterEach(() => {
  delete process.env.VIBECHECK_TOOL_BIN_DIR;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A project dir, and a knip standing in for the bundled one that answers a scan with `body`. */
function fakeKnip(body: string): string {
  const root = mkdtempSync(join(tmpdir(), "vibecheck-knip-"));
  dirs.push(root);
  const bin = join(root, "bin");
  writeFileSync(join(root, "package.json"), '{"name":"demo"}\n');
  mkdirSync(bin);
  writeFileSync(
    join(bin, "knip"),
    `#!/bin/sh\n[ "$1" = --version ] && { echo 6.50.0; exit 0; }\n${body}\n`,
  );
  chmodSync(join(bin, "knip"), 0o755);
  process.env.VIBECHECK_TOOL_BIN_DIR = bin;
  return root;
}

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

describe("a tool with no readable report", () => {
  it("a JSON report with nothing in it is a clean run, not a failure", () => {
    const root = fakeKnip(`echo '{"files":[],"issues":[]}'`);
    expect(runKnip(root)).toEqual([]);
    expect(toolsWithoutResultsThisRun().has("knip")).toBe(false);
  });

  it("a line printed before the report (cardtable's vitest config) does not hide it", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const report = JSON.stringify({
      files: [],
      issues: [
        {
          file: "src/a.ts",
          exports: [{ name: "unused", line: 1, col: 1, pos: 0 }],
        },
      ],
    });
    const root = fakeKnip(
      `echo 'vitest: 4 workers (31.3 GB, 12 cores)'; echo '${report}'; exit 1`,
    );
    expect(runKnip(root).length).toBeGreaterThan(0);
    expect(toolsWithoutResultsThisRun().has("knip")).toBe(false);
    expect(log.mock.calls.map((c) => String(c[0])).join("\n")).toContain(
      "vitest: 4 workers",
    );
    log.mockRestore();
  });

  it("output that is not JSON is recorded with what knip printed, and is not a crash", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const root = fakeKnip(
      `echo 'ERROR: Error loading eslint.config.js' >&2; echo 'not json'; exit 2`,
    );
    expect(runKnip(root)).toEqual([]);
    expect(toolsWithoutResultsThisRun().get("knip")).toBe("output is not JSON");
    expect(crashedToolsThisRun().has("knip")).toBe(false);
    const line = warn.mock.calls.map((c) => String(c[0])).join("\n");
    expect(line).toMatch(/^::warning::knip gave no readable report/m);
    expect(line).toContain("status=2");
    expect(line).toContain("Error loading eslint.config.js");
    warn.mockRestore();
  });

  it("keeps its open issues open, while another tool's missing finding still closes", async () => {
    process.env.GITHUB_REPOSITORY = "WolffM/demo";
    gh.open = [issue(21, "knip"), issue(22, "jscpd")];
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
    expect(gh.closed).toEqual([22]);
  });
});

describe("safeParseJson", () => {
  it("parses a whole report, a report after a banner, and refuses text with no report", () => {
    expect(safeParseJson('{"a":1}')).toEqual({ a: 1 });
    expect(safeParseJson("banner\nmore banner\n[1,2]")).toEqual([1, 2]);
    expect(safeParseJson("banner\n{not json")).toBeNull();
    expect(safeParseJson("no report at all")).toBeNull();
    expect(safeParseJson("")).toBeNull();
  });
});
