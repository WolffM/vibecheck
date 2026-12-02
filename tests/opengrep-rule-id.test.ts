/**
 * opengrep names a rule after its config's path, and vibeCheck loads the
 * rules from the runner's temp dir, so the raw rule ID carries the runner
 * slot. The same finding scanned on another slot must keep its fingerprint.
 */
import { describe, expect, it } from "vitest";
import { parseOpengrepOutput } from "../src/parsers/security.js";

type Input<F extends (...args: never[]) => unknown> = Parameters<F>[0];

// The check_id hadoku-conjure's scan reported on 2026-12-02, and the same rule
// as it would arrive from another runner slot.
const RULE =
  "opengrep-rules.yaml.github-actions.security.third-party-action-not-pinned-to-commit-sha.third-party-action-not-pinned-to-commit-sha";
const fromSlot = (slot: string) =>
  parseOpengrepOutput({
    results: [
      {
        check_id: `home.hadoku-ci..hadoku.jit.${slot}._work._temp.${RULE}`,
        path: ".github/workflows/ci.yml",
        start: { line: 12, col: 9 },
        end: { line: 12, col: 40 },
        extra: {
          message:
            "An action sourced from a third-party repository is not pinned to a full length commit SHA.",
          severity: "WARNING",
          metadata: {},
        },
      },
    ],
  } satisfies Input<typeof parseOpengrepOutput>)[0];

describe("opengrep rule IDs", () => {
  it("drop the runner's path, so a finding keeps its fingerprint across slots", () => {
    const a = fromSlot("slot0");
    const b = fromSlot("slot1");
    expect(a.ruleId).toBe(RULE.slice("opengrep-rules.".length));
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(a.title).toBe(
      "Opengrep: third-party-action-not-pinned-to-commit-sha",
    );
  });

  it("leave a rule from a config outside opengrep-rules as it is", () => {
    const local = parseOpengrepOutput({
      results: [
        {
          check_id: "javascript.lang.security.detect-child-process",
          path: "a.js",
          start: { line: 1, col: 1 },
          end: { line: 1, col: 9 },
          extra: {
            message: "child_process with input",
            severity: "ERROR",
            metadata: {},
          },
        },
      ],
    } satisfies Input<typeof parseOpengrepOutput>)[0];
    expect(local.ruleId).toBe("javascript.lang.security.detect-child-process");
  });
});
