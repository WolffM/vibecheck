/**
 * Tool Utilities
 *
 * Shared helpers for tool execution, including availability checking,
 * running with fallbacks, config file detection, and output parsing.
 */

import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

// ============================================================================
// Types
// ============================================================================

export interface ToolRunOptions {
  cwd: string;
  shell?: boolean;
  maxBuffer?: number;
  encoding?: BufferEncoding;
  /**
   * The tool's name on its findings and issue labels, when it differs from
   * the command (`depcruise` files as `dependency-cruiser`). A crash is
   * recorded under it, or that tool's open issues would close as resolved.
   */
  tool?: string;
}

export interface ToolAvailability {
  available: boolean;
  useNpx: boolean;
}

// ============================================================================
// Tool Availability
// ============================================================================

/**
 * The line of `--version` output that carries the version. Not simply the
 * first: pmd opens with an ASCII-art banner.
 */
function versionLine(result: SpawnSyncReturns<string>): string {
  const lines = `${result.stdout ?? ""}\n${result.stderr ?? ""}`
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.find((l) => /\d+\.\d+/.test(l)) ?? lines[0] ?? "(no version)";
}

const namedTools = new Set<string>();

/** Log a tool's version and where it came from, once per scan (#592). */
function nameTool(command: string, version: string, where: string): void {
  if (namedTools.has(command)) return;
  namedTools.add(command);
  console.log(`  ${command}: ${version} (${where})`);
}

/**
 * Check if a tool is available (try direct command, then npx fallback), and
 * log the version that will run and where it came from. Before #592 no scan
 * log named any tool's version or path.
 */
export function isToolAvailable(
  command: string,
  npxFallback = true,
): ToolAvailability {
  // Try direct command first
  const directCheck = spawnSync(command, ["--version"], {
    encoding: "utf-8",
    shell: true,
    stdio: "pipe",
  });

  if (!directCheck.error && directCheck.status === 0) {
    const path = spawnSync(
      process.platform === "win32" ? "where" : "command",
      process.platform === "win32" ? [command] : ["-v", command],
      { encoding: "utf-8", shell: true, stdio: "pipe" },
    ).stdout?.split(/\r?\n/)[0]?.trim();
    nameTool(command, versionLine(directCheck), `at ${path || "PATH"}`);
    return { available: true, useNpx: false };
  }

  // Try npx fallback if enabled
  if (npxFallback) {
    const npxCheck = spawnSync("npx", [command, "--version"], {
      encoding: "utf-8",
      shell: true,
      stdio: "pipe",
    });

    if (!npxCheck.error && npxCheck.status === 0) {
      nameTool(command, versionLine(npxCheck), "via npx");
      return { available: true, useNpx: true };
    }
  }

  return { available: false, useNpx: false };
}

// ============================================================================
// Tool Execution
// ============================================================================

/**
 * Tools whose process crashed this run, by name, with why. Every runner turns
 * its own errors into "0 findings", which reads exactly like a clean result:
 * on 2026-12-02 knip died with "Illegal instruction" on claw-5 and claw-10 and
 * vibeCheck logged "Found 0 findings", and a scan like that would have closed
 * every open dead-code issue as resolved.
 */
const crashedTools = new Map<string, string>();

const CRASH_TEXT =
  /Illegal instruction|Segmentation fault|Bus error|core dumped/;

/** Record `tool` as crashed when its process died on a signal. */
export function noteToolCrash(
  tool: string,
  result: SpawnSyncReturns<string>,
): void {
  const status = result.status ?? 0;
  const stderr = result.stderr ?? "";
  const text = CRASH_TEXT.exec(stderr)?.[0];
  if (!result.signal && status < 128 && !text) return;
  const why = [
    result.signal ? `killed by ${result.signal}` : `exited ${status}`,
    text,
  ]
    .filter(Boolean)
    .join(": ");
  crashedTools.set(tool.toLowerCase(), why);
  console.error(
    `::error::${tool} crashed (${why}) on ${process.env.RUNNER_NAME ?? "this machine"}; its findings are missing from this run and its open issues stay open.`,
  );
}

export function crashedToolsThisRun(): ReadonlyMap<string, string> {
  return crashedTools;
}

/**
 * Tools that ran but gave nothing to read: output that is not the report they
 * print. On 2026-12-02 hadoku-cardtable's knip ran on an AVX2 runner and
 * vibeCheck logged "Found 0 findings" with no other line, while the same knip
 * on a fresh checkout printed a JSON report with findings. Like a crash, that
 * proves nothing resolved. Unlike a crash it does not fail the scan yet: it
 * warns until we know how often it happens.
 */
const unreadableTools = new Map<string, string>();

/** Record that `tool` produced no report this run, and print what it did produce. */
export function noteToolUnreadable(
  tool: string,
  result: SpawnSyncReturns<string> | undefined,
  why: string,
): void {
  if (crashedTools.has(tool.toLowerCase())) return;
  unreadableTools.set(tool.toLowerCase(), why);
  const head = (s: string | undefined) =>
    JSON.stringify((s ?? "").trim().slice(0, 300));
  console.warn(
    `::warning::${tool} gave no readable report (${why}) on ${process.env.RUNNER_NAME ?? "this machine"}; its findings are missing from this run and its open issues stay open.` +
      (result
        ? ` status=${result.status} signal=${result.signal} error=${result.error?.message ?? "none"} stderr=${head(result.stderr)} stdout=${head(result.stdout)}`
        : ""),
  );
}

/** Every tool whose findings are missing this run (crashed or unreadable), with why. */
export function toolsWithoutResultsThisRun(): ReadonlyMap<string, string> {
  return new Map([...unreadableTools, ...crashedTools]);
}

/**
 * Run a tool command with automatic npx fallback.
 */
export function runTool(
  command: string,
  args: string[],
  options: ToolRunOptions & { useNpx?: boolean },
): SpawnSyncReturns<string> {
  const {
    cwd,
    shell = true,
    maxBuffer = 50 * 1024 * 1024,
    encoding = "utf-8",
    useNpx = false,
    tool,
  } = options;

  const spawnOptions = {
    cwd,
    encoding,
    shell,
    maxBuffer,
  };

  if (useNpx) {
    const viaNpx = spawnSync("npx", [command, ...args], spawnOptions);
    noteToolCrash(tool ?? command, viaNpx);
    return viaNpx;
  }

  // Try direct command first
  const result = spawnSync(command, args, spawnOptions);

  // If the direct command is missing or failed silently, try npx. A command
  // that CRASHED is not missing: retrying it through npx loses the crash and
  // can fetch something else entirely.
  const crashed = Boolean(result.signal) || (result.status ?? 0) >= 128;
  if (!crashed && (result.error || (result.status !== 0 && !result.stdout))) {
    const viaNpx = spawnSync("npx", [command, ...args], spawnOptions);
    noteToolCrash(tool ?? command, viaNpx);
    return viaNpx;
  }

  noteToolCrash(tool ?? command, result);
  return result;
}

// ============================================================================
// Config File Detection
// ============================================================================

/**
 * Find the first existing config file from a list of candidates.
 * Returns the filename (not full path) if found, null otherwise.
 */
export function findConfigFile(
  rootPath: string,
  candidates: string[],
): string | null {
  for (const candidate of candidates) {
    if (existsSync(join(rootPath, candidate))) {
      return candidate;
    }
  }
  return null;
}

// ============================================================================
// Output Parsing
// ============================================================================

/** Line starts tried after the whole output fails, so a huge output stays cheap. */
const MAX_JSON_STARTS = 20;

/**
 * Parse a tool's JSON report, or return null.
 *
 * A tool that loads the target's own config files can have that config print
 * to stdout ahead of the report: on 2026-12-02 hadoku-cardtable's vitest
 * config printed "vitest: 4 workers (31.3 GB, 12 cores)" before knip's JSON,
 * and the whole report was read as "0 findings". So when the whole output is
 * not JSON, the report is taken from the first line that starts one and
 * parses to the end, and the skipped text is printed.
 */
export function safeParseJson<T>(output: string): T | null {
  const trimmed = output.trim();
  if (!trimmed) return null;
  const whole = tryParse<T>(trimmed);
  if (whole !== undefined) return whole;

  let tries = 0;
  for (const m of trimmed.matchAll(/\n(?=[[{])/g)) {
    if (++tries > MAX_JSON_STARTS) break;
    const at = m.index + 1;
    const parsed = tryParse<T>(trimmed.slice(at));
    if (parsed !== undefined) {
      console.log(
        `  (skipped non-JSON output before the report: ${JSON.stringify(trimmed.slice(0, Math.min(at, 200)).trim())})`,
      );
      return parsed;
    }
  }
  return null;
}

function tryParse<T>(text: string): T | undefined {
  if (!text.startsWith("{") && !text.startsWith("[")) return undefined;
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined;
  }
}

// ============================================================================
// Directory Utilities
// ============================================================================

/** Common directories to exclude from analysis */
export const COMMON_EXCLUDE_DIRS = [
  ".trunk",
  "node_modules",
  ".git",
  "build",
  "target",
  "dist",
  "venv",
  ".venv",
  "__pycache__",
];

/** Pre-built exclude string for general tools (comma-separated) */
export const EXCLUDE_DIRS_COMMON = COMMON_EXCLUDE_DIRS.slice(0, 3).join(","); // .trunk,node_modules,.git

/** Pre-built exclude string for Python tools (includes venv) */
export const EXCLUDE_DIRS_PYTHON = [
  ...COMMON_EXCLUDE_DIRS.slice(0, 3),
  "venv",
  ".venv",
].join(",");

/**
 * Check if a path should be excluded from analysis: it is inside one of the
 * common exclude directories, or under one of the repo's `audit.exclude`
 * prefixes (repo-relative, as `excludePrefixes` normalizes them).
 */
export function shouldExcludePath(filePath: string, repoExcludes: string[] = []): boolean {
  const normalizedPath = filePath.replace(/\\/g, "/").replace(/^\.\//, "");

  if (
    repoExcludes.some(
      (prefix) => normalizedPath === prefix || normalizedPath.startsWith(`${prefix}/`),
    )
  ) {
    return true;
  }

  for (const excludeDir of COMMON_EXCLUDE_DIRS) {
    // Match paths that start with the exclude dir or contain it as a segment
    if (
      normalizedPath.startsWith(`${excludeDir}/`) ||
      normalizedPath.includes(`/${excludeDir}/`) ||
      normalizedPath === excludeDir
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Find existing directories from a list of common source directories.
 */
export function findSourceDirs(
  rootPath: string,
  candidates?: string[],
): string[] {
  const defaultCandidates = ["src", "lib", "app", "scripts", "packages"];
  const dirs = candidates || defaultCandidates;

  return dirs.filter((dir) => existsSync(join(rootPath, dir)));
}

/**
 * Find directories containing Cargo.toml files (for Rust projects).
 * Returns an array of directory paths that contain Cargo.toml.
 */
export function findCargoDirectories(rootPath: string): string[] {
  const cargoDirs: string[] = [];

  // Check root first
  if (existsSync(join(rootPath, "Cargo.toml"))) {
    cargoDirs.push(rootPath);
  }

  // Check common subdirectories that might contain Rust code
  const candidates = [
    "test-fixtures",
    "rust",
    "crates",
    "src",
    "lib",
    "examples",
  ];

  for (const candidate of candidates) {
    const candidatePath = join(rootPath, candidate);
    if (
      existsSync(candidatePath) &&
      existsSync(join(candidatePath, "Cargo.toml"))
    ) {
      cargoDirs.push(candidatePath);
    }
  }

  return cargoDirs;
}

// ============================================================================
// Output Processing
// ============================================================================

/**
 * Strip ANSI escape codes from output.
 */
function stripAnsiCodes(output: string): string {
  return output.replace(/\x1B\[[0-9;]*[A-Za-z]/g, "");
}

/**
 * Extract JSON object or array from mixed output (may contain ANSI codes, progress text, etc.).
 * Returns the extracted JSON string or null if not found.
 */
export function extractJsonFromMixedOutput(
  output: string,
  marker?: string,
): string | null {
  // Strip ANSI codes first
  const clean = stripAnsiCodes(output);

  // If a marker is provided, look for JSON containing that marker
  if (marker) {
    const pattern = new RegExp(
      `\\{[\\s\\S]*"${marker}"[\\s\\S]*\\}(?=\\s*$|\\n)`,
    );
    const match = clean.match(pattern);
    return match ? match[0] : null;
  }

  // Otherwise try to find any JSON object or array
  // Look for JSON object
  const objMatch = clean.match(/\{[\s\S]*\}(?=\s*$|\n)/);
  if (objMatch) {
    try {
      JSON.parse(objMatch[0]);
      return objMatch[0];
    } catch {
      // Not valid JSON, continue
    }
  }

  // Look for JSON array
  const arrMatch = clean.match(/\[[\s\S]*\](?=\s*$|\n)/);
  if (arrMatch) {
    try {
      JSON.parse(arrMatch[0]);
      return arrMatch[0];
    } catch {
      // Not valid JSON
    }
  }

  return null;
}
