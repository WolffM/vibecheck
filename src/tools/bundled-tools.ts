/**
 * The tools vibeCheck brings with it, and the one copy of each that runs.
 *
 * Until 2026-12-03 a scan ran whichever copy a PATH or npx lookup found:
 * - depcruise: action.yml installed 18.9.0 globally, but the action's own
 *   node_modules/.bin sat ahead of it on PATH, so its devDependency 17.3.6
 *   ran. That was the copy that ran out of heap on hadoku-cardtable (#566),
 *   and bumping the pin changed nothing (#592).
 * - jscpd: never installed by action.yml. `npx jscpd` from the target's cwd
 *   cannot see the action's node_modules, so it ran whatever the runner's
 *   npx cache held. One host's cache held 4.0.5, 4.3.0 and 5.4.3, and an
 *   empty cache fetched the registry's latest.
 * - knip ran the target's own copy when it declared one, else the global pin.
 * No log line named the copy that ran.
 *
 * Now this package's own dependencies are the pins (exact versions,
 * pnpm-lock.yaml frozen), every runner spawns that copy by absolute path, and
 * the scan logs each one's path and version the first time it runs.
 */

import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { noteToolCrash } from "./tool-utils.js";

const ACTION_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");

/** Each bundled package, and the bin a runner spawns from it. */
const BINS = {
  "dependency-cruiser": "depcruise",
  jscpd: "jscpd",
  knip: "knip",
  typescript: "tsc",
} as const;

export type BundledTool = keyof typeof BINS;

export interface ResolvedTool {
  tool: BundledTool;
  /** Absolute path of the bin that runs. */
  path: string;
  /** What the bin itself reports, or null when it did not answer. */
  version: string | null;
  /** The exact version package.json pins. */
  pinned: string;
}

const pins = (
  JSON.parse(readFileSync(join(ACTION_ROOT, "package.json"), "utf-8")) as {
    dependencies: Record<string, string>;
  }
).dependencies;

/** A bin's first semver-looking token: depcruise says `18.9.0`, tsc `Version 5.9.3`. */
export function versionOf(output: string): string | null {
  return /\b\d+\.\d+\.\d+(?:-[\w.]+)?\b/.exec(output)?.[0] ?? null;
}

const resolved = new Map<string, ResolvedTool>();

/**
 * The copy of `tool` this scan runs, logged with its version the first time.
 *
 * VIBECHECK_TOOL_BIN_DIR replaces node_modules/.bin, so tests can stand a
 * script in for a tool. A scan prints the path either way, and a version that
 * is not the pin is a warning.
 */
export function bundledTool(tool: BundledTool): ResolvedTool {
  const binDir =
    process.env.VIBECHECK_TOOL_BIN_DIR ?? join(ACTION_ROOT, "node_modules", ".bin");
  const bin = BINS[tool];
  const path = join(binDir, process.platform === "win32" ? `${bin}.cmd` : bin);
  const cached = resolved.get(path);
  if (cached) return cached;

  const pinned = pins[tool];
  const probe = spawnSync(path, ["--version"], {
    encoding: "utf-8",
    shell: process.platform === "win32",
    timeout: 60_000,
  });
  const version = probe.error ? null : versionOf(probe.stdout ?? "");
  const found: ResolvedTool = { tool, path, version, pinned };
  resolved.set(path, found);

  console.log(`  ${tool} ${version ?? "(no version)"} at ${path}`);
  if (version !== pinned) {
    console.warn(
      `::warning::${tool} at ${path} reports ${version ?? "no version"}${probe.error ? ` (${probe.error.message})` : ""}, but vibeCheck pins ${pinned}; this scan's ${tool} findings come from a copy nothing pinned.`,
    );
  }
  return found;
}

/** Run the bundled `tool`, recording a crash under `as` (the name its issues carry). */
export function runBundledTool(
  tool: BundledTool,
  args: string[],
  options: { cwd: string; as?: string; env?: NodeJS.ProcessEnv; timeout?: number },
): SpawnSyncReturns<string> {
  const { path } = bundledTool(tool);
  const result = spawnSync(path, args, {
    cwd: options.cwd,
    env: options.env,
    encoding: "utf-8",
    shell: process.platform === "win32",
    maxBuffer: 256 * 1024 * 1024,
    timeout: options.timeout,
  });
  noteToolCrash(options.as ?? tool, result);
  return result;
}
