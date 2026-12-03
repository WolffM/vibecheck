/**
 * One finding, one ADO work item. The work-item sink matched by title with the
 * file stripped, so hadoku-cardtable's two import cycles (draft.ts, flip.ts:
 * same tool, same rule) would land on one work item, the second overwriting
 * the first (vibecheck#623).
 *
 * ADO's I/O is replaced; selection, titles and fingerprints are real.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Finding, RunContext } from "../src/core/types.js";
import { DEFAULT_CONFIG } from "../src/core/types.js";
import { detectRepo } from "../src/core/repo-detect.js";
import type { AdoWorkItem } from "../src/ado/ado-api.js";
import { generateWorkItemTitle } from "../src/output/workitem-formatter.js";
import { parseDepcruiseOutput } from "../src/parsers/typescript.js";
import { mergeIssues } from "../src/utils/fingerprints.js";

type Input<F extends (...args: never[]) => unknown> = Parameters<F>[0];

const ado = vi.hoisted(() => ({
  existing: [] as AdoWorkItem[],
  created: [] as number[],
  updated: [] as { id: number; description: string }[],
  next: 500,
}));

vi.mock("../src/ado/ado-api.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/ado/ado-api.js")>();
  return {
    ...real,
    getAdoConfig: () => ({ org: "o", project: "p", pat: "x" }),
    queryWorkItemsByTag: async () => ado.existing,
    createWorkItem: async () => {
      const id = ado.next++;
      ado.created.push(id);
      return id;
    },
    updateWorkItem: async (_c: unknown, p: { id: number; description: string }) => {
      ado.updated.push({ id: p.id, description: p.description });
    },
    closeWorkItem: async () => {},
    withRateLimit: <T>(fn: () => Promise<T>) => fn(),
  };
});

const { processFindings } = await import("../src/ado/findings-to-workitems.js");

async function context(): Promise<RunContext> {
  return {
    repo: { owner: "WolffM", name: "demo", defaultBranch: "main", commit: "0".repeat(40) },
    profile: await detectRepo(process.cwd()),
    config: {
      ...DEFAULT_CONFIG,
      issues: { ...DEFAULT_CONFIG.issues!, severity_threshold: "low", confidence_threshold: "low" },
    },
    cadence: "weekly",
    runNumber: 7,
    workspacePath: process.cwd(),
    outputDir: ".vibecheck-output",
  };
}

function cardtableCycles(): Finding[] {
  const cycle = (from: string, to: string) => ({
    type: "cycle",
    from,
    to,
    rule: { severity: "warn", name: "no-circular" },
    cycle: [
      { name: to, dependencyTypes: ["local", "import"] },
      { name: from, dependencyTypes: ["local", "import"] },
    ],
  });
  return mergeIssues(
    parseDepcruiseOutput({
      violations: [
        cycle("packages/shared/src/draft.ts", "packages/shared/src/semantics.ts"),
        cycle("packages/ui-shell/src/motion/flip.ts", "packages/ui-shell/src/motion/index.ts"),
      ],
    } satisfies Input<typeof parseDepcruiseOutput>),
    "same-file-tool",
  );
}

beforeEach(() => {
  ado.existing = [];
  ado.created = [];
  ado.updated = [];
  ado.next = 500;
});

describe("ADO work item matching", () => {
  it("two findings of one rule in different files get a work item each", async () => {
    const [draft, flip] = cardtableCycles();
    // draft.ts's cycle already has its work item; flip.ts's is new.
    ado.existing = [
      {
        id: 223,
        title: generateWorkItemTitle(draft),
        description: "",
        state: "Active",
        tags: [],
        url: "",
        metadata: { fingerprint: draft.fingerprint, lastSeenRun: 6 },
      },
    ];
    const stats = await processFindings([draft, flip], await context());
    expect(stats.created).toBe(1);
    // #223 is only ever written with draft.ts's own finding.
    for (const u of ado.updated) expect(u.description).toContain(draft.fingerprint);
  });

  it("a pre-fingerprint work item is adopted by one finding, never by two", async () => {
    const [draft, flip] = cardtableCycles();
    ado.existing = [
      { id: 7, title: generateWorkItemTitle(draft), description: "", state: "Active", tags: [], url: "" },
    ];
    const stats = await processFindings([draft, flip], await context());
    expect(ado.updated.map((u) => u.id)).toEqual([7]);
    expect(stats.created).toBe(1);
  });
});
