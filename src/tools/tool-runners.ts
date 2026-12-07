/**
 * Tool Runners
 *
 * Main entry point for all tool runners.
 * Re-exports language-specific runners from ./runners/ modules.
 */

import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Finding } from "../core/types.js";
import { writeFleetActionlintConfig } from "./actionlint-config.js";
import {
  extractJsonFromMixedOutput,
  noteToolUnreadable,
} from "./tool-utils.js";
import {
  alignTrunkToRepo,
  installedPackageVersion,
  trunkExcludeFilter,
} from "./trunk-config.js";
import { parseTrunkOutput, type TrunkOutput } from "../parsers/index.js";
import { MAX_OUTPUT_BUFFER, TOOL_INIT_TIMEOUT_MS } from "../utils/shared.js";

// Re-export all language-specific runners
export {
  runTsc,
  runJscpd,
  runDependencyCruiser,
  runKnip,
  runEslint,
} from "./runners/typescript.js";
export { runRuff, runMypy, runBandit, runVulture } from "./runners/python.js";
export { runPmd, runSpotBugs } from "./runners/java.js";
export { runDetekt } from "./runners/kotlin.js";
export { runOpengrep } from "./runners/security.js";
export { runClippy, runCargoAudit, runCargoDeny } from "./runners/rust.js";

// ============================================================================
// Trunk Runner (kept here due to complexity and special handling)
// ============================================================================

/**
 * Trunk reports a linter run that failed under `taskFailures`, apart from the
 * issues, and still exits as a normal check, so vibeCheck never saw one. On
 * 2026-12-04 trunk on hadoku-housemodel listed 27 failed eslint runs and 2
 * failed stylelint runs; the same day a claw-1 scan there got no bandit or
 * yamllint findings from trunk, with nothing logged to say why (trunk's
 * bandit, black, isort and yamllint all fail there: "Error while executing").
 * Each failure is kept here, per linter, with what trunk's detail file says
 * went wrong; once every tool has run, executeTools decides what it costs.
 */
export function noteTrunkTaskFailures(output: TrunkOutput, rootPath: string): void {
  const byLinter = new Map<string, { files: string[]; detailPath?: string }>();
  for (const failure of output.taskFailures ?? []) {
    const entry = byLinter.get(failure.name) ?? { files: [], detailPath: failure.detailPath };
    entry.files.push(failure.message);
    byLinter.set(failure.name, entry);
  }
  for (const [linter, { files, detailPath }] of byLinter) {
    trunkFailures.set(
      linter,
      `trunk's ${linter} failed on ${files.length} run(s), first ${files[0]}: ${trunkFailureTitle(rootPath, detailPath)}`,
    );
  }
}

const trunkFailures = new Map<string, string>();

/** Each trunk linter with a failed run this scan, with why. */
export function trunkTaskFailuresThisRun(): ReadonlyMap<string, string> {
  return trunkFailures;
}

/**
 * One line naming every linter trunk ran and every one that failed. It is
 * the evidence fleet-manager's `trunk-linters` job proof matches: on seven
 * claws in 2026-12 trunk's bandit, black, isort and yamllint could not
 * execute ("execve failed: Permission denied") while every scan succeeded.
 * A linter that failed may be missing from `lintActions`, so it counts as
 * run either way.
 */
export function trunkLinterSummary(output: TrunkOutput): string {
  const failed = [...new Set((output.taskFailures ?? []).map((f) => f.name))].sort();
  const ran = [...new Set([...(output.lintActions ?? []).map((a) => a.linter), ...failed])].sort();
  return `  Trunk linters: ${ran.length} ran (${ran.join(", ")}), ${failed.length} failed${failed.length ? `: ${failed.join(", ")}` : ""}`;
}

/** The `title:` of a trunk failure detail file, or why there is none. */
function trunkFailureTitle(rootPath: string, detailPath: string | undefined): string {
  if (!detailPath) return "trunk gave no detail file";
  const path = join(rootPath, detailPath);
  if (!existsSync(path)) return `detail file ${detailPath} is missing`;
  const title = /^title:\s*(.*)$/m.exec(readFileSync(path, "utf-8"));
  return title ? title[1].trim() : `no title in ${detailPath}`;
}

/**
 * Run Trunk check and capture output.
 * Trunk wraps multiple linters (ESLint, Prettier, etc.)
 */
export function runTrunk(
  rootPath: string,
  args: string[] = ["check", "--all"],
): Finding[] {
  console.log("Running Trunk...");

  // Skip trunk for non-JS/TS repos — trunk is a JS/TS-focused meta-linter
  if (process.env.HAS_JS !== "true") {
    console.log("  Skipping trunk (not a JS/TS project)");
    return [];
  }

  try {
    // Check for TRUNK_PATH env var (set by trunk-io/trunk-action/setup)
    const trunkPathEnv = process.env.TRUNK_PATH;
    let trunkCmd: string[] = [];

    if (trunkPathEnv) {
      // Use trunk from TRUNK_PATH (set by GitHub Action)
      const versionCheck = spawnSync(trunkPathEnv, ["--version"], {
        encoding: "utf-8",
        shell: true,
      });
      if (versionCheck.status === 0) {
        console.log(`  Using trunk from TRUNK_PATH: ${trunkPathEnv}`);
        trunkCmd = [trunkPathEnv];
      } else {
        console.log(
          `  TRUNK_PATH set but trunk not working, trying to download...`,
        );
        // trunk-io/trunk-action downloads a launcher script that itself
        // downloads the real binary on first run. Re-download and initialize.
        const tmpDir = process.env.TRUNK_TMPDIR || "/tmp";
        const trunkBinary = `${tmpDir}/trunk-downloaded`;
        console.log(`  Downloading trunk launcher to ${trunkBinary}...`);
        const dlResult = spawnSync(
          "bash",
          [
            "-c",
            'curl -fsSL "https://trunk.io/releases/trunk" -o "' +
              trunkBinary +
              '" && chmod u+x "' +
              trunkBinary +
              '"',
          ],
          {
            encoding: "utf-8",
            timeout: 30000,
          },
        );
        console.log(
          `  Download result: status=${dlResult.status}, stdout=${(dlResult.stdout || "").trim().slice(0, 100)}, stderr=${(dlResult.stderr || "").trim().slice(0, 100)}`,
        );
        if (dlResult.status === 0) {
          // The downloaded file is a launcher that downloads the real binary on first run.
          // Run it once to trigger the download.
          console.log(`  Initializing trunk (downloading real binary)...`);
          const initResult = spawnSync(
            "bash",
            ["-c", '"' + trunkBinary + '" version 2>&1'],
            {
              encoding: "utf-8",
              timeout: 120000,
            },
          );
          console.log(
            `  Init result: status=${initResult.status}, output=${(initResult.stdout || "").trim().slice(0, 200)}`,
          );
          if (initResult.status === 0) {
            console.log(`  Downloaded and initialized trunk`);
            trunkCmd = [trunkBinary];
          }
        }
      }
    }

    if (trunkCmd.length === 0) {
      // Try global trunk (might be on PATH)
      const globalCheck = spawnSync("trunk", ["--version"], {
        encoding: "utf-8",
        shell: true,
      });
      if (globalCheck.status === 0) {
        console.log("  Using trunk from PATH");
        trunkCmd = ["trunk"];
      }
    }

    if (trunkCmd.length === 0) {
      // Check if trunk is available via pnpm
      const versionCheck = spawnSync("pnpm", ["exec", "trunk", "--version"], {
        cwd: rootPath,
        encoding: "utf-8",
        shell: true,
      });
      if (!versionCheck.error && versionCheck.status === 0) {
        trunkCmd = ["pnpm", "exec", "trunk"];
      }
    }

    if (trunkCmd.length === 0) {
      console.log("  Trunk not installed, skipping");
      return [];
    }

    // Check if trunk is initialized in the repo, if not, initialize it
    const trunkConfigPath = join(rootPath, ".trunk", "trunk.yaml");
    if (!existsSync(trunkConfigPath)) {
      console.log("  Trunk not initialized, running trunk init...");
      const initResult = spawnSync(
        trunkCmd[0],
        [...trunkCmd.slice(1), "init", "-n"],
        {
          cwd: rootPath,
          encoding: "utf-8",
          shell: true,
          timeout: TOOL_INIT_TIMEOUT_MS,
        },
      );
      if (initResult.status !== 0) {
        console.log(
          `  Trunk init failed: ${initResult.stderr || initResult.stdout}`,
        );
        return [];
      }
      console.log("  Trunk initialized successfully");
      const aligned = alignTrunkToRepo(
        readFileSync(trunkConfigPath, "utf-8"),
        (pkg) => installedPackageVersion(rootPath, pkg),
      );
      if (aligned.pinned.length) {
        writeFileSync(trunkConfigPath, aligned.yaml);
        console.log(
          `  Trunk linters moved to the repo's own versions: ${aligned.pinned.join(", ")}`,
        );
      }
    }

    const excludeFilter = trunkExcludeFilter(
      readFileSync(trunkConfigPath, "utf-8"),
    );
    const trunkArgs = [
      ...args,
      ...(excludeFilter ? [excludeFilter] : []),
      "--output=json",
      "--no-progress",
    ];
    console.log(
      `  Running: ${trunkCmd[0]} ${[...trunkCmd.slice(1), ...trunkArgs].join(" ")}`,
    );

    const actionlint = writeFleetActionlintConfig(rootPath);
    let trunkResult: SpawnSyncReturns<string>;
    try {
      trunkResult = spawnSync(
        trunkCmd[0],
        [...trunkCmd.slice(1), ...trunkArgs],
        {
          cwd: rootPath,
          encoding: "utf-8",
          shell: true,
          maxBuffer: MAX_OUTPUT_BUFFER,
        },
      );
    } finally {
      actionlint.cleanup();
    }

    // Trunk outputs JSON but may include ANSI codes, extract JSON portion
    const output = trunkResult.stdout || "";
    const stderr = trunkResult.stderr || "";

    console.log(`  Trunk exit code: ${trunkResult.status}`);
    if (stderr && stderr.length < 500) {
      console.log(`  Trunk stderr: ${stderr}`);
    }

    // Extract JSON from mixed output (handles ANSI codes)
    // Try to find JSON with "issues" field first, then fall back to any JSON
    let jsonStr = extractJsonFromMixedOutput(output, "issues");
    if (!jsonStr) {
      // Trunk may return JSON without issues field when there are no findings
      jsonStr = extractJsonFromMixedOutput(output);
    }

    if (jsonStr) {
      try {
        const trunkOutput = JSON.parse(jsonStr);
        // Trunk refused the command (a bad flag, a broken config) and ran
        // no linter: that is no report, not a clean one.
        if (trunkOutput.user_exception) {
          noteToolUnreadable(
            "trunk",
            trunkResult,
            `trunk refused the run: ${trunkOutput.user_exception}`,
          );
          return [];
        }
        noteTrunkTaskFailures(trunkOutput, rootPath);
        console.log(trunkLinterSummary(trunkOutput));
        // Check if issues field exists
        if (!trunkOutput.issues || trunkOutput.issues.length === 0) {
          const fileCount = trunkOutput.checkStats?.fileCount || "unknown";
          console.log(`  Trunk checked ${fileCount} files, no issues found`);
          return [];
        }
        const findings = parseTrunkOutput(trunkOutput).filter(
          (f) =>
            !(
              actionlint.labelsUnknown &&
              f.tool === "actionlint" &&
              f.ruleId === "runner-label"
            ),
        );
        console.log(`  Parsed ${findings.length} findings from trunk JSON`);
        return findings;
      } catch (e) {
        console.warn("Failed to parse Trunk JSON output:", e);
      }
    } else {
      console.log("  No JSON found in trunk output");
      if (output.length < 1000) {
        console.log("  Output:", output);
      }
    }
  } catch (error) {
    console.warn("Trunk not available or failed:", error);
  }

  return [];
}
