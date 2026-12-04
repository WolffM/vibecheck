/**
 * Tool Runners
 *
 * Main entry point for all tool runners.
 * Re-exports language-specific runners from ./runners/ modules.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Finding } from "../core/types.js";
import {
  extractJsonFromMixedOutput,
  noteToolUnreadable,
} from "./tool-utils.js";
import { parseTrunkOutput } from "../parsers/index.js";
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
 * Trunk linters vibeCheck never runs, even where the repo's trunk.yaml enables
 * them. `trunk init` turns grype on in any repo with a lockfile, and trunk
 * points grype's vulnerability database at the checkout's own cache dir
 * (`~/.cache/trunk/repos/<checkout>/results/grype`), so every repo and runner
 * slot downloads its own 3.5 GB copy. On 2026-12-04 eleven of them filled
 * claw-2 to 91%. grype also spent 106-469 s a scan and reported nothing:
 * osv-scanner reads the same lockfiles and is where vulnerable-deps comes from.
 */
const TRUNK_EXCLUDED_LINTERS = ["grype"];

/** The linter names under `lint: enabled:` in a trunk.yaml, without versions. */
export function trunkEnabledLinters(trunkYaml: string): string[] {
  const enabled: string[] = [];
  let inLint = false;
  let enabledIndent = -1;
  for (const line of trunkYaml.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const indent = line.length - line.trimStart().length;
    if (indent === 0) {
      inLint = line.startsWith("lint:");
      enabledIndent = -1;
      continue;
    }
    if (!inLint) continue;
    if (enabledIndent >= 0) {
      const item = /^\s*-\s*([^@\s#]+)/.exec(line);
      if (item && indent >= enabledIndent) {
        enabled.push(item[1]);
        continue;
      }
      if (indent <= enabledIndent) enabledIndent = -1;
    }
    if (/^\s*enabled:\s*$/.test(line)) enabledIndent = indent;
    const flow = /^\s*enabled:\s*\[(.*)\]/.exec(line);
    if (flow) {
      for (const entry of flow[1].split(",")) {
        const name = entry
          .trim()
          .replace(/^["']|["']$/g, "")
          .split("@")[0];
        if (name) enabled.push(name);
      }
    }
  }
  return enabled;
}

/**
 * The `--filter` that keeps TRUNK_EXCLUDED_LINTERS from running, or null when
 * the config enables none of them. Trunk rejects a filter naming a linter its
 * plugins don't define ("[--filter] 'grype' is not a supported linter") and
 * then runs nothing, so only linters the config enables are named.
 */
export function trunkExcludeFilter(trunkYaml: string): string | null {
  const enabled = new Set(trunkEnabledLinters(trunkYaml));
  const excluded = TRUNK_EXCLUDED_LINTERS.filter((l) => enabled.has(l));
  return excluded.length
    ? `--filter=${excluded.map((l) => `-${l}`).join(",")}`
    : null;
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

    const trunkResult = spawnSync(
      trunkCmd[0],
      [...trunkCmd.slice(1), ...trunkArgs],
      {
        cwd: rootPath,
        encoding: "utf-8",
        shell: true,
        maxBuffer: MAX_OUTPUT_BUFFER,
      },
    );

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
        // Check if issues field exists
        if (!trunkOutput.issues || trunkOutput.issues.length === 0) {
          const fileCount = trunkOutput.checkStats?.fileCount || "unknown";
          console.log(`  Trunk checked ${fileCount} files, no issues found`);
          return [];
        }
        const findings = parseTrunkOutput(trunkOutput);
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
