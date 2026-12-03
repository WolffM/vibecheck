/**
 * hadoku-cardtable's two import cycles, as its 2026-12-03 scan (run
 * 47183661595) reported them, merged as analyze merges them before filing:
 * the same tool and rule in different files. They are the pair whose issues
 * (#223, #224) the old title-based duplicate pass collapsed (vibecheck#623).
 */
import type { Finding } from "../../src/core/types.js";
import { parseDepcruiseOutput } from "../../src/parsers/typescript.js";
import { mergeIssues } from "../../src/utils/fingerprints.js";

type Input<F extends (...args: never[]) => unknown> = Parameters<F>[0];

export function cardtableCycles(): Finding[] {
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
  const parsed = parseDepcruiseOutput({
    violations: [
      cycle("packages/shared/src/draft.ts", "packages/shared/src/semantics.ts"),
      cycle("packages/ui-shell/src/motion/flip.ts", "packages/ui-shell/src/motion/index.ts"),
    ],
  } satisfies Input<typeof parseDepcruiseOutput>);
  return mergeIssues(parsed, "same-file-tool");
}
