/**
 * opengrep's unpinned-action rule leaves the scanned repo's own actions alone.
 *
 * The rule treats every owner but `actions/` and `github/` as third-party, so
 * each fleet repo's `WolffM/hadoku-actions/*@v1` and `WolffM/vibecheck@main`
 * were medium security findings: 118 of the 119 open on 2026-12-06 (#662).
 *
 * The fixture is opengrep 1.26.0's real report for one workflow holding a
 * GitHub-owned, two same-owner (one lower-cased), a third-party, a look-alike
 * owner and a SHA-pinned action. Only the four unpinned non-GitHub ones match.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseOpengrepOutput, type OpengrepOutput } from "../src/parsers/security.js";

const report = (): OpengrepOutput =>
  JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "opengrep-unpinned-actions.json"), "utf-8"));

const flagged = (owner?: string) =>
  parseOpengrepOutput(report(), owner).map((f) => f.evidence?.snippet?.trim());

describe("third-party-action-not-pinned-to-commit-sha", () => {
  it("matches all four unpinned non-GitHub actions without an owner", () => {
    expect(flagged()).toHaveLength(4);
  });

  it("drops the scanned repo owner's own actions, in any case", () => {
    expect(flagged("WolffM")).toEqual(["- uses: pnpm/action-setup@v4", "- uses: WolffMirror/tools@v2"]);
  });

  it("keeps every match for another owner", () => {
    expect(flagged("octo-org")).toHaveLength(4);
  });

  it("leaves other rules alone", () => {
    const other = report();
    for (const r of other.results) r.check_id = r.check_id.replace("third-party-action", "some-other-rule");
    expect(parseOpengrepOutput(other, "WolffM")).toHaveLength(4);
  });
});
