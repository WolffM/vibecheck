/**
 * GitHub refuses an issue body over 65,536 characters. On 2026-12-02 a
 * duplicate-code finding merged across hundreds of files passed that in
 * hadoku-cardtable and aborted the scan after 1 of 153 issues.
 */
import { describe, it, expect } from "vitest";
import { DEFAULT_CONFIG, type RunContext } from "../src/core/types.js";
import { detectRepo } from "../src/core/repo-detect.js";
import { generateIssueBody } from "../src/output/issue-formatter.js";
import { parseJscpdOutput } from "../src/parsers/typescript.js";
import {
  extractFingerprintFromBody,
  mergeIssues,
} from "../src/utils/fingerprints.js";

type Input<F extends (...args: never[]) => unknown> = Parameters<F>[0];

const GITHUB_LIMIT = 65_536;

async function context(): Promise<RunContext> {
  return {
    repo: {
      owner: "WolffM",
      name: "hadoku-cardtable",
      defaultBranch: "main",
      commit: "0".repeat(40),
    },
    profile: await detectRepo(process.cwd()),
    config: DEFAULT_CONFIG,
    cadence: "weekly",
    runNumber: 1,
    workspacePath: process.cwd(),
    outputDir: ".vibecheck-output",
  };
}

/**
 * jscpd output shaped like hadoku-cardtable's on 2026-12-02: hundreds of clone
 * pairs inside one large file, which merge into one finding per file.
 */
function manyClones(n: number) {
  const PATH = "games/magic/ui/src/play/live/gestures/gestures.test.ts";
  const at = (line: number) => ({
    name: PATH,
    start: line,
    end: line + 40,
    startLoc: { line, column: 0 },
    endLoc: { line: line + 40, column: 1 },
  });
  return parseJscpdOutput({
    duplicates: Array.from({ length: n }, (_, i) => ({
      format: "typescript",
      lines: 40,
      tokens: 300,
      fragment:
        "  it('drags a card onto the stack', async () => {\n    await drag(card, stack);\n  });\n".repeat(
          14,
        ),
      firstFile: at(1 + i * 100),
      secondFile: at(51 + i * 100),
    })),
    statistics: {
      total: {
        lines: 1,
        tokens: 1,
        sources: 1,
        clones: n,
        duplicatedLines: 1,
        duplicatedTokens: 1,
        percentage: 1,
      },
    },
  } as Input<typeof parseJscpdOutput>);
}

describe("issue body size", () => {
  it("a finding merged from hundreds of clones fits, and keeps its fingerprint", async () => {
    const merged = mergeIssues(manyClones(600));
    const big = merged.reduce((a, b) =>
      a.locations.length >= b.locations.length ? a : b,
    );
    expect(big.locations.length).toBeGreaterThan(500);

    const body = generateIssueBody(big, await context());
    expect(body.length).toBeLessThanOrEqual(GITHUB_LIMIT);
    expect(body).toContain("**Truncated:**");
    // The next run finds this issue again by the marker at the end.
    expect(extractFingerprintFromBody(body)).toBe(big.fingerprint);
    // One path per file, however many clones it holds.
    expect(body).toMatch(
      /<!-- vibecheck:ai:files=games\/magic\/ui\/src\/play\/live\/gestures\/gestures\.test\.ts -->/,
    );
    expect((body.match(/^```/gm) ?? []).length % 2).toBe(0);
    expect((body.match(/<details>/g) ?? []).length).toBe(
      (body.match(/<\/details>/g) ?? []).length,
    );
  });

  it("an ordinary finding is untouched", async () => {
    const [one] = mergeIssues(manyClones(1));
    const body = generateIssueBody(one, await context());
    expect(body).not.toContain("**Truncated:**");
    expect(body).toContain("\n---\n\n<details>\n<summary>Metadata</summary>");
  });
});
