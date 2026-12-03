/**
 * One finding, one issue. On 2026-12-02 hadoku-cardtable's scan matched 45
 * findings to ~10 issues by tool+rule alone (every jscpd finding is
 * `duplicate-code`), and each update overwrote the finding before it.
 *
 * GitHub's I/O is replaced; everything else (selection, matching, titles,
 * bodies, fingerprints) is the real pipeline.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExistingIssue, Finding, RunContext } from "../src/core/types.js";
import { DEFAULT_CONFIG } from "../src/core/types.js";
import { detectRepo } from "../src/core/repo-detect.js";
import { generateIssueTitle } from "../src/output/issue-formatter.js";
import { parseBanditOutput } from "../src/parsers/python.js";
import { parseJscpdOutput } from "../src/parsers/typescript.js";
import { extractFingerprintFromBody, mergeIssues } from "../src/utils/fingerprints.js";
import { cardtableCycles } from "./helpers/cardtable-cycles.js";

type Input<F extends (...args: never[]) => unknown> = Parameters<F>[0];

const gh = vi.hoisted(() => ({
  open: [] as ExistingIssue[],
  created: [] as { number: number; title: string; body: string }[],
  updated: [] as { number: number; body: string }[],
  closed: [] as { number: number; comment: string }[],
  next: 100,
}));

vi.mock("../src/github/github.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/github/github.js")>();
  return {
    ...real,
    ensureLabels: async () => {},
    searchIssuesByLabel: async (
      _o: string,
      _r: string,
      _labels: string[],
      state: string,
    ) => (state === "open" ? gh.open : []),
    createIssue: async (
      _o: string,
      _r: string,
      p: { title: string; body: string },
    ) => {
      const number = gh.next++;
      gh.created.push({ number, title: p.title, body: p.body });
      return number;
    },
    updateIssue: async (
      _o: string,
      _r: string,
      p: { number: number; body: string },
    ) => {
      gh.updated.push({ number: p.number, body: p.body });
    },
    closeIssue: async (
      _o: string,
      _r: string,
      number: number,
      comment: string,
    ) => {
      gh.closed.push({ number, comment });
    },
    withRateLimit: <T>(fn: () => Promise<T>) => fn(),
  };
});

const { processFindings } = await import("../src/github/sarif-to-issues.js");

async function context(): Promise<RunContext> {
  return {
    repo: {
      owner: "WolffM",
      name: "demo",
      defaultBranch: "main",
      commit: "0".repeat(40),
    },
    profile: await detectRepo(process.cwd()),
    config: {
      ...DEFAULT_CONFIG,
      issues: {
        ...DEFAULT_CONFIG.issues!,
        severity_threshold: "low",
        confidence_threshold: "low",
      },
    },
    cadence: "weekly",
    runNumber: 7,
    workspacePath: process.cwd(),
    outputDir: ".vibecheck-output",
  };
}

function clones(): Finding[] {
  const at = (name: string) => ({
    name,
    start: 1,
    end: 30,
    startLoc: { line: 1, column: 0 },
    endLoc: { line: 30, column: 1 },
  });
  return parseJscpdOutput({
    duplicates: ["a", "b", "c"].map((x) => ({
      format: "typescript",
      lines: 30,
      tokens: 200,
      fragment: `export const ${x} = 1;`,
      firstFile: at(`src/${x}/one.ts`),
      secondFile: at(`src/${x}/two.ts`),
    })),
    statistics: {
      total: {
        lines: 1,
        tokens: 1,
        sources: 1,
        clones: 3,
        duplicatedLines: 1,
        duplicatedTokens: 1,
        percentage: 1,
      },
    },
  } as Input<typeof parseJscpdOutput>);
}

/** The open issues a finding was filed as, carrying its fingerprint. */
function filedAs(findings: Finding[], firstNumber: number): ExistingIssue[] {
  return findings.map((f, i) => ({
    number: firstNumber + i,
    title: generateIssueTitle(f),
    body: `<!-- vibecheck:fingerprint=${f.fingerprint} -->`,
    state: "open",
    labels: [],
    metadata: { fingerprint: f.fingerprint, lastSeenRun: 6, consecutiveMisses: 0 },
  }));
}

function asserts(): Finding[] {
  return parseBanditOutput({
    errors: [],
    generated_at: "2026-12-02T00:00:00Z",
    metrics: {},
    results: ["tools/one.py", "tools/two.py"].map((filename) => ({
      code: "subprocess.Popen(cmd, shell=True)",
      col_offset: 0,
      end_col_offset: 33,
      filename,
      issue_confidence: "HIGH",
      issue_severity: "HIGH",
      issue_cwe: {
        id: 78,
        link: "https://cwe.mitre.org/data/definitions/78.html",
      },
      issue_text: "subprocess call with shell=True identified, security issue.",
      line_number: 3,
      line_range: [3],
      more_info:
        "https://bandit.readthedocs.io/en/latest/plugins/b602_subprocess_popen_with_shell_equals_true.html",
      test_id: "B602",
      test_name: "subprocess_popen_with_shell_equals_true",
    })),
  } satisfies Input<typeof parseBanditOutput>);
}

beforeEach(() => {
  process.env.GITHUB_REPOSITORY = "WolffM/demo";
  gh.open = [];
  gh.created = [];
  gh.updated = [];
  gh.closed = [];
  gh.next = 100;
});

describe("issue matching", () => {
  it("files one issue per finding, even when they share a tool and rule", async () => {
    const findings = [...clones(), ...asserts()];
    const stats = await processFindings(findings, await context());
    expect(stats.created).toBe(5);
    expect(stats.updated).toBe(0);
    const fingerprints = gh.created.map((c) =>
      extractFingerprintFromBody(c.body),
    );
    expect(new Set(fingerprints).size).toBe(5);
  });

  it("the next run finds each issue again by its own fingerprint", async () => {
    const ctx = await context();
    const findings = [...clones(), ...asserts()];
    await processFindings(findings, ctx);
    gh.open = gh.created.map((c) => ({
      number: c.number,
      title: c.title,
      body: c.body,
      state: "open",
      labels: [],
      metadata: {
        fingerprint: extractFingerprintFromBody(c.body)!,
        lastSeenRun: 7,
        consecutiveMisses: 0,
      },
    }));
    gh.created = [];

    const stats = await processFindings(findings, { ...ctx, runNumber: 8 });
    expect(stats.created).toBe(0);
    // Every update landed on the issue that holds that finding's fingerprint.
    for (const u of gh.updated) {
      const owner = gh.open.find((i) => i.number === u.number)!;
      expect(extractFingerprintFromBody(u.body)).toBe(
        owner.metadata!.fingerprint,
      );
    }
    expect(new Set(gh.updated.map((u) => u.number)).size).toBe(
      gh.updated.length,
    );
  });

  it("a pre-fingerprint issue is adopted by one finding, never by two", async () => {
    const [first] = asserts();
    gh.open = [
      {
        number: 7,
        title: generateIssueTitle(first),
        body: "filed before fingerprints existed",
        state: "open",
        labels: [],
      },
    ];
    const stats = await processFindings(asserts(), await context());
    expect(gh.updated.map((u) => u.number)).toEqual([7]);
    expect(stats.created).toBe(1);
  });
});

describe("duplicate issues", () => {
  it("two live findings of one rule in different files are not duplicates (hadoku-cardtable#223, #224)", async () => {
    const cycles = cardtableCycles();
    // The fixture is the real pair: these are the fingerprints #223 and #224 carry.
    expect(cycles.map((f) => f.fingerprint)).toEqual([
      "sha256:a8c7e03a7ef05ead31f8e95fd274c79d229ea197144ca659ee49313d18477021",
      "sha256:a597932bfbeaeb529e9e368897b2f905d0215bc7c6a9bcbed8433a9da2fb813a",
    ]);
    gh.open = filedAs(cycles, 223);

    const stats = await processFindings(cycles, await context());
    expect(gh.closed).toEqual([]);
    expect(stats.closed).toBe(0);
    expect(stats.created).toBe(0);
    expect(gh.updated.map((u) => u.number).sort()).toEqual([223, 224]);
  });

  it("findings of one rule across files survive run after run, with no refile and no close", async () => {
    const ctx = await context();
    gh.open = filedAs([...cardtableCycles(), ...asserts()], 223);
    for (const runNumber of [8, 9, 10]) {
      gh.updated = [];
      const stats = await processFindings([...cardtableCycles(), ...asserts()], { ...ctx, runNumber });
      expect(gh.closed).toEqual([]);
      expect(stats.created).toBe(0);
    }
  });

  it("two open issues that carry one finding's fingerprint: the one the run matched is kept", async () => {
    const [draft] = cardtableCycles();
    const [older] = filedAs([draft], 223);
    const [newer] = filedAs([draft], 250);
    gh.open = [older, newer];

    const stats = await processFindings([draft], await context());
    expect(gh.updated.map((u) => u.number)).toEqual([250]);
    expect(gh.closed.map((c) => c.number)).toEqual([223]);
    expect(gh.closed[0].comment).toContain("#250");
    expect(stats.closed).toBe(1);
  });

  it("an issue without a fingerprint is never closed as a duplicate", async () => {
    const [draft, flip] = cardtableCycles();
    gh.open = [...filedAs([flip], 224)].concat({
      number: 7,
      title: generateIssueTitle(draft),
      body: "filed before fingerprints existed",
      state: "open",
      labels: [],
    });
    await processFindings([flip], await context());
    expect(gh.closed).toEqual([]);
  });

  it("an issue whose finding is gone is closed once, not again as 'superseded' by another file (hadoku-cardtable#141)", async () => {
    // Bandit's findings in one file merged across rules, as analyze files them.
    const banditIn = (filename: string) =>
      mergeIssues(
        parseBanditOutput({
          errors: [],
          generated_at: "2026-12-02T00:00:00Z",
          metrics: {},
          results: [
            ["B404", "blacklist", 1],
            ["B603", "subprocess_without_shell_equals_true", 5],
          ].map(([test_id, test_name, line_number]) => ({
            code: "import subprocess",
            col_offset: 0,
            end_col_offset: 17,
            filename,
            issue_confidence: "HIGH",
            issue_severity: "LOW",
            issue_cwe: { id: 78, link: "https://cwe.mitre.org/data/definitions/78.html" },
            issue_text: "subprocess use",
            line_number: line_number as number,
            line_range: [line_number as number],
            more_info: "https://bandit.readthedocs.io/",
            test_id: test_id as string,
            test_name: test_name as string,
          })),
        } satisfies Input<typeof parseBanditOutput>),
        "same-file-tool",
      );
    const [cards] = banditIn("scripts/cards.py");
    const [soundscape] = banditIn("scripts/music-soundscape.py");
    expect(generateIssueTitle(cards)).toMatch(/issues across/);
    gh.open = filedAs([cards], 141);

    // cards.py's finding is gone this run; music-soundscape.py's is new.
    await processFindings([soundscape], await context());
    expect(gh.closed.map((c) => c.number)).toEqual([141]);
    expect(gh.closed[0].comment).not.toMatch(/superseded/);
  });
});
