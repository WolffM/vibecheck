/**
 * TypeScript/JavaScript Tool Runners
 *
 * Runners for TypeScript/JavaScript analysis tools:
 * - tsc (TypeScript compiler)
 * - jscpd (copy-paste detector)
 * - dependency-cruiser (architecture)
 * - knip (dead code)
 */

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Finding } from "../../core/types.js";
import {
  findConfigFile,
  findSourceDirs,
  isToolAvailable,
  noteToolCrash,
  noteToolUnreadable,
  runTool,
  safeParseJson,
} from "../tool-utils.js";
import {
  parseTscTextOutput,
  parseTscOutput,
  parseJscpdOutput,
  parseDepcruiseOutput,
  parseKnipOutput,
  parseEslintOutput,
  type DepcruiseOutput,
  type KnipOutput,
  type EslintOutput,
} from "../../parsers/index.js";

// ESM equivalent of __dirname
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Run TypeScript type checking.
 */
export function runTsc(rootPath: string): Finding[] {
  console.log("Running TypeScript check...");
  const allFindings: Finding[] = [];

  try {
    // Check main project
    const result = spawnSync("npx", ["tsc", "--noEmit", "--pretty", "false"], {
      cwd: rootPath,
      encoding: "utf-8",
      shell: true,
    });

    // tsc exits with error code when there are type errors
    const output = result.stdout + result.stderr;
    const diagnostics = parseTscTextOutput(output);
    allFindings.push(...parseTscOutput(diagnostics));

    // Also check test-fixtures if it has its own tsconfig
    const testFixturesDir = join(rootPath, "test-fixtures");
    const testFixturesConfig = join(testFixturesDir, "tsconfig.json");
    if (existsSync(testFixturesConfig)) {
      console.log("  Also checking test-fixtures...");
      // Run from vibeCheck action's directory (parent of src/tools/runners/) to use its TypeScript
      const vibeCheckRoot = join(__dirname, "../../..");
      const fixturesResult = spawnSync(
        "npx",
        [
          "tsc",
          "--project",
          testFixturesConfig,
          "--noEmit",
          "--pretty",
          "false",
        ],
        {
          cwd: vibeCheckRoot,
          encoding: "utf-8",
          shell: true,
        },
      );
      const fixturesOutput = fixturesResult.stdout + fixturesResult.stderr;
      const fixturesDiagnostics = parseTscTextOutput(fixturesOutput);
      console.log(
        `  Found ${fixturesDiagnostics.length} TypeScript errors in test-fixtures`,
      );
      allFindings.push(...parseTscOutput(fixturesDiagnostics));
    }
  } catch (error) {
    console.warn("TypeScript check failed:", error);
  }

  return allFindings;
}

/**
 * Run jscpd (copy-paste detector).
 */
export function runJscpd(rootPath: string, minTokens: number = 70): Finding[] {
  console.log(`Running jscpd (min-tokens: ${minTokens})...`);

  try {
    const outputDir = join(rootPath, ".vibecheck-output");
    const outputPath = join(outputDir, "jscpd-report.json");

    // Files/patterns that commonly have legitimate duplicate content
    const ignorePatterns = [
      "**/node_modules/**",
      "**/dist/**",
      "**/build/**",
      "**/.git/**",
      "**/.vibecheck-output/**",
      "**/.trunk/**",
      // Lock files - always have duplicate structure
      "**/package-lock.json",
      "**/pnpm-lock.yaml",
      "**/yarn.lock",
      "**/Gemfile.lock",
      "**/Cargo.lock",
      "**/poetry.lock",
      "**/composer.lock",
      // Generated/minified files
      "**/*.min.js",
      "**/*.min.css",
      "**/*.generated.*",
      // Data, not code: repeated keys and records are its shape. Generated deck
      // pools in hadoku-cardtable merged into 1,000+-occurrence findings, and
      // vibecheck's own trends.json filed #366.
      "**/*.json",
      // Prose and logs, not code (planning evidence logs in hadoku-cardtable).
      "**/*.md",
      "**/*.txt",
      "**/vendor/**",
      // Test snapshots
      "**/__snapshots__/**",
      "**/*.snap",
    ];

    // jscpd writes its report to a file; its result only says whether it crashed.
    const result = spawnSync(
      "npx",
      [
        "jscpd",
        ".",
        `--min-tokens=${minTokens}`,
        "--min-lines=5",
        "--reporters=json",
        `--output=${outputDir}`,
        `--ignore="${ignorePatterns.join(",")}"`,
      ],
      {
        cwd: rootPath,
        encoding: "utf-8",
        shell: true,
      },
    );
    noteToolCrash("jscpd", result);

    if (existsSync(outputPath)) {
      const output = JSON.parse(readFileSync(outputPath, "utf-8"));
      const findings = parseJscpdOutput(output);
      console.log(`  Found ${findings.length} findings`);
      return findings;
    }
  } catch (error) {
    console.warn("jscpd failed:", error);
  }

  return [];
}

/**
 * The rule set used when a repo has no dependency-cruiser config of its own.
 *
 * `--no-config --validate true`, used until 2026-12-02, validates against an
 * EMPTY rule set: it never reported a cycle in any repo. It also followed
 * imports into node_modules, which ran Node out of heap on hadoku-cardtable
 * (5,540 modules, none of them the repo's own .ts). This is the one rule the
 * check exists for, named as issue-categories maps it, and the repo's own
 * code only.
 */
export const DEFAULT_DEPCRUISE_CONFIG = {
  forbidden: [
    {
      name: "no-circular",
      severity: "warn",
      comment: "An import cycle in the repo's own code.",
      from: {},
      to: { circular: true },
    },
  ],
  options: { doNotFollow: { path: "node_modules" } },
};

/**
 * Run dependency-cruiser for circular dependencies and architecture violations.
 */
export function runDependencyCruiser(
  rootPath: string,
  configPath?: string,
): Finding[] {
  console.log("Running dependency-cruiser...");

  try {
    const { available, useNpx } = isToolAvailable("depcruise");
    if (!available) {
      console.log("  dependency-cruiser not installed, skipping");
      return [];
    }

    // Determine source directories to scan
    const srcDirs = findSourceDirs(rootPath, [
      "src",
      "lib",
      "app",
      "scripts",
      "packages",
      "test-fixtures",
    ]);
    if (srcDirs.length === 0) {
      console.log(
        "  No source directories found (src, lib, app, scripts, packages)",
      );
      return [];
    }

    // Check for config file
    const config =
      configPath ||
      findConfigFile(rootPath, [
        ".dependency-cruiser.cjs",
        ".dependency-cruiser.js",
      ]);
    const args = [...srcDirs, "--output-type", "json"];

    let generated: string | undefined;
    if (config) {
      args.push("--config", config);
      console.log(`  Using config: ${config}`);
    } else {
      generated = mkdtempSync(join(tmpdir(), "vibecheck-depcruise-"));
      const file = join(generated, "no-circular.json");
      writeFileSync(file, JSON.stringify(DEFAULT_DEPCRUISE_CONFIG));
      args.push("--config", file);
      console.log(
        "  Running with vibeCheck's no-circular rule (no config file)",
      );
    }

    let result;
    try {
      result = runTool("depcruise", args, {
        cwd: rootPath,
        useNpx,
        tool: "dependency-cruiser",
      });
    } finally {
      if (generated) rmSync(generated, { recursive: true, force: true });
    }

    // dependency-cruiser outputs JSON to stdout even with violations
    const output = result.stdout || "";
    const parsed = safeParseJson<DepcruiseOutput>(output);
    if (parsed) {
      const findings = parseDepcruiseOutput(parsed);
      console.log(`  Found ${findings.length} findings`);
      return findings;
    }
    noteToolUnreadable(
      "dependency-cruiser",
      result,
      output.trim() ? "output is not JSON" : "no output",
    );
  } catch (error) {
    noteToolUnreadable(
      "dependency-cruiser",
      undefined,
      `threw: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  return [];
}

/**
 * Run knip for unused exports and dead code detection.
 */
export function runKnip(rootPath: string, configPath?: string): Finding[] {
  console.log("Running knip...");

  try {
    // Check if this project has knip installed locally (check package.json)
    const packageJsonPath = join(rootPath, "package.json");
    let hasLocalKnip = false;

    if (existsSync(packageJsonPath)) {
      try {
        const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf-8"));
        const allDeps = {
          ...packageJson.dependencies,
          ...packageJson.devDependencies,
        };
        hasLocalKnip = "knip" in allDeps;
      } catch {
        // Ignore parse errors
      }
    }

    const args = ["--reporter", "json"];

    // Check for config file (optional)
    const config =
      configPath ||
      findConfigFile(rootPath, [
        "knip.json",
        "knip.jsonc",
        "knip.ts",
        ".knip.json",
        ".knip.jsonc",
      ]);

    if (config) {
      args.push("--config", config);
      console.log(`  Using config: ${config}`);
    } else {
      console.log("  Running with auto-detection (no config file)");
    }

    // Use pnpm exec if knip is a local dependency (handles pnpm's module resolution)
    // Otherwise fall back to npx which works for npm/yarn or when knip is not local
    let result;
    if (hasLocalKnip) {
      // Check if pnpm is available (pnpm-lock.yaml exists)
      const hasPnpm = existsSync(join(rootPath, "pnpm-lock.yaml"));
      if (hasPnpm) {
        // Set NODE_PATH to ensure knip can resolve modules from the target repo
        const nodeModulesPath = join(rootPath, "node_modules");
        const env = {
          ...process.env,
          NODE_PATH: nodeModulesPath,
        };
        result = spawnSync("pnpm", ["exec", "knip", ...args], {
          cwd: rootPath,
          encoding: "utf-8",
          shell: true,
          env,
        });
        noteToolCrash("knip", result);
      } else {
        result = runTool("knip", args, { cwd: rootPath, useNpx: true });
      }
    } else {
      result = runTool("knip", args, { cwd: rootPath, useNpx: true });
    }

    // knip outputs JSON to stdout, exits with code 1 if issues found
    const output = result.stdout || "";

    const parsed = safeParseJson<KnipOutput>(output);
    if (parsed) {
      const findings = parseKnipOutput(parsed);
      console.log(`  Found ${findings.length} findings`);
      return findings;
    }
    // knip prints a JSON report even when it finds nothing, so anything else
    // is a run that did not happen.
    noteToolUnreadable(
      "knip",
      result,
      output.trim() ? "output is not JSON" : "no output",
    );
  } catch (error) {
    noteToolUnreadable(
      "knip",
      undefined,
      `threw: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  return [];
}

/**
 * Run ESLint for JavaScript/TypeScript linting.
 * Runs as a standalone tool (not through Trunk) to ensure config is loaded properly.
 */
export function runEslint(rootPath: string): Finding[] {
  console.log("Running ESLint...");

  try {
    // Check for ESLint config
    const configFile = findConfigFile(rootPath, [
      "eslint.config.mjs",
      "eslint.config.js",
      "eslint.config.cjs",
      ".eslintrc.js",
      ".eslintrc.cjs",
      ".eslintrc.json",
      ".eslintrc.yml",
      ".eslintrc.yaml",
    ]);

    if (!configFile) {
      console.log("  No ESLint config found, skipping");
      return [];
    }

    console.log(`  Using config: ${configFile}`);

    // Find source directories to scan
    const srcDirs = findSourceDirs(rootPath, [
      "src",
      "lib",
      "app",
      "test-fixtures",
    ]);

    if (srcDirs.length === 0) {
      console.log("  No source directories found");
      return [];
    }

    console.log(`  Scanning directories: ${srcDirs.join(", ")}`);

    // Run ESLint with JSON output
    const args = [
      ...srcDirs,
      "--format",
      "json",
      "--no-error-on-unmatched-pattern",
    ];

    // Check if ESLint is a local dependency - need to use pnpm exec to resolve config imports
    const packageJsonPath = join(rootPath, "package.json");
    let hasLocalEslint = false;
    if (existsSync(packageJsonPath)) {
      try {
        const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf-8"));
        const allDeps = {
          ...packageJson.dependencies,
          ...packageJson.devDependencies,
        };
        hasLocalEslint = "eslint" in allDeps;
      } catch {
        // Ignore parse errors
      }
    }

    let result;
    // Check if node_modules are installed (eslint exists locally)
    const hasNodeModules = existsSync(join(rootPath, "node_modules", "eslint"));

    // Modern ESLint configs (eslint.config.mjs) require local dependencies to be installed
    // because they import packages like @eslint/js and typescript-eslint
    const isModernConfig =
      configFile.endsWith(".mjs") || configFile.endsWith("eslint.config.js");

    if (hasLocalEslint && hasNodeModules) {
      // Use pnpm exec for pnpm projects to properly resolve local dependencies
      const hasPnpm = existsSync(join(rootPath, "pnpm-lock.yaml"));
      if (hasPnpm) {
        console.log("  Using pnpm exec for local ESLint");
        result = spawnSync("pnpm", ["exec", "eslint", ...args], {
          cwd: rootPath,
          encoding: "utf-8",
          shell: true,
        });
      } else {
        // Try npx with local eslint
        result = runTool("eslint", args, { cwd: rootPath, useNpx: true });
      }
    } else if (isModernConfig && !hasNodeModules) {
      // Modern configs require imports - skip if dependencies not installed
      console.log(
        "  Skipping: modern ESLint config requires installed dependencies",
      );
      console.log("  Install node_modules to enable ESLint analysis");
      return [];
    } else {
      // Fall back to global/npx eslint for legacy configs
      const { available, useNpx } = isToolAvailable("eslint");
      if (!available) {
        console.log("  ESLint not installed, skipping");
        return [];
      }
      result = runTool("eslint", args, { cwd: rootPath, useNpx });
    }

    // ESLint exits with code 1 when there are linting errors
    // The JSON output is in stdout regardless
    const output = result.stdout || "";

    if (!output.trim()) {
      console.log("  No output from ESLint");
      // Log stderr to help diagnose issues
      if (result.stderr) {
        console.log(`  stderr: ${result.stderr.substring(0, 500)}`);
      }
      if (
        result.status !== null &&
        result.status !== 0 &&
        result.status !== 1
      ) {
        console.log(`  Exit code: ${result.status}`);
      }
      return [];
    }

    // pnpm exec may prefix output with messages - try to find JSON array
    let jsonOutput = output;
    const jsonStart = output.indexOf("[");
    if (jsonStart > 0) {
      console.log(`  Note: Extracting JSON from position ${jsonStart}`);
      jsonOutput = output.substring(jsonStart);
    }

    const parsed = safeParseJson<EslintOutput>(jsonOutput);
    if (parsed) {
      const findings = parseEslintOutput(parsed);
      console.log(`  Found ${findings.length} findings`);
      return findings;
    } else {
      console.log("  Failed to parse ESLint output");
      console.log(`  Output preview: ${output.substring(0, 300)}`);
      if (result.stderr) {
        console.log(`  stderr: ${result.stderr.substring(0, 200)}`);
      }
    }
  } catch (error) {
    console.warn("ESLint failed:", error);
  }

  return [];
}
