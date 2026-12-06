/**
 * Deletion candidates, shared by the agent briefing and the finding
 * packages. Its own module so neither of those has to import the other.
 */

import type { AuditRunResult } from "./index.js";

/**
 * High-confidence deletion candidates: below-gate singles included —
 * deletion is the one action where a single strong state signal
 * (verified orphan, whole-file dead) is directly actionable.
 */
export function deletionCandidates(
  result: AuditRunResult,
): { path: string; reason: string }[] {
  const out = new Map<string, string>();
  for (const entry of result.lanes.consistency?.entries ?? []) {
    if (entry.orphan) {
      out.set(
        entry.path,
        "orphaned — zero import fan-in, no declared entry point",
      );
    }
  }
  for (const entry of result.lanes.deadcode?.entries ?? []) {
    if (entry.unusedFile) {
      out.set(
        entry.path,
        (out.has(entry.path) ? out.get(entry.path) + "; " : "") +
          "knip: entire file unreferenced",
      );
    }
  }
  const suppressed = new Set(
    result.ledger.suppressed.map((s) =>
      s.fingerprint.split(":").slice(1).join(":"),
    ),
  );
  return [...out.entries()]
    .filter(([path]) => !suppressed.has(path))
    .map(([path, reason]) => ({ path, reason }))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
}
