/**
 * Configuration Loader
 *
 * Loads and validates vibecheck configuration files.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_CONFIG,
  type Cadence,
  type Confidence,
  type RepoProfile,
  type Severity,
  type VibeCopConfig,
} from "./types.js";

// ============================================================================
// Validators
// ============================================================================

/**
 * Validate severity threshold value.
 */
export function isValidSeverityThreshold(
  value: string,
): value is Severity | "info" {
  return ["info", "low", "medium", "high", "critical"].includes(value);
}

/**
 * Validate confidence threshold value.
 */
export function isValidConfidenceThreshold(value: string): value is Confidence {
  return ["low", "medium", "high"].includes(value);
}

// ============================================================================
// YAML Parsing (Simplified)
// ============================================================================

/**
 * Very basic YAML parser for vibecheck.yml structure.
 * For production, use the 'yaml' npm package.
 */
function parseSimpleYaml(content: string): VibeCopConfig {
  // This is a simplified parser - for production use a real YAML library
  const config: VibeCopConfig = { version: 1 };

  try {
    // Remove comments and parse as basic key-value
    // For MVP, just return defaults - config parsing would need yaml package
    const _lines = content.split("\n").filter((l) => !l.trim().startsWith("#"));
    console.log(
      "Note: Full YAML parsing requires yaml package. Using defaults.",
    );
    void _lines; // TODO: implement proper YAML parsing
  } catch {
    // Fallback to defaults
  }

  return config;
}

// ============================================================================
// Config Loading
// ============================================================================

/**
 * Load vibecheck.yml config from repo root.
 */
export function loadVibeCopConfig(
  rootPath: string,
  configPath: string = "vibecheck",
): VibeCopConfig {
  // vibeCompact repos may configure via vibecompact.json; it wins when
  // present so audit-only repos need only one consistent prefix.
  if (configPath === "vibecheck") {
    const compactPath = join(rootPath, "vibecompact.json");
    if (existsSync(compactPath)) {
      try {
        const content = readFileSync(compactPath, "utf-8");
        console.log(`Loaded config from ${compactPath}`);
        return JSON.parse(content);
      } catch (error) {
        console.warn(`Failed to parse ${compactPath}: ${error}`);
      }
    }
  }
  // Try JSON first, then YAML
  const baseName = configPath.replace(/\.(json|yml|yaml)$/, "");
  const jsonPath = join(rootPath, `${baseName}.json`);
  const ymlPath = join(rootPath, `${baseName}.yml`);

  // Try JSON config first
  if (existsSync(jsonPath)) {
    try {
      const content = readFileSync(jsonPath, "utf-8");
      console.log(`Loaded config from ${jsonPath}`);
      return JSON.parse(content);
    } catch (error) {
      console.warn(`Failed to parse JSON config: ${error}`);
    }
  }

  // Try YAML config
  if (existsSync(ymlPath)) {
    try {
      const content = readFileSync(ymlPath, "utf-8");
      console.log(`Config file found at ${ymlPath}`);
      return parseSimpleYaml(content);
    } catch (error) {
      console.warn(`Failed to parse YAML config: ${error}`);
    }
  }

  console.log(
    `No config file found at ${jsonPath} or ${ymlPath}, using defaults`,
  );
  return { version: 1 };
}

// ============================================================================
// Tool Enablement
// ============================================================================

/**
 * Determine if a tool should run based on config and cadence.
 */
export function shouldRunTool(
  enabled: boolean | "auto" | Cadence | undefined,
  _profile: RepoProfile,
  currentCadence: Cadence,
  toolDetector: () => boolean,
): boolean {
  if (enabled === false) return false;
  if (enabled === true) return true;

  // A cadence says when a tool runs; its detector still says whether it
  // applies. Every tool's default is a cadence, so without this every tool ran
  // on every repo (knip on Python: "Unable to find package.json").
  if (enabled === "daily" || enabled === "weekly" || enabled === "monthly") {
    const cadenceOrder = { daily: 0, weekly: 1, monthly: 2 };
    return cadenceOrder[currentCadence] >= cadenceOrder[enabled] && toolDetector();
  }

  // Auto-detect
  if (enabled === "auto" || enabled === undefined) {
    return toolDetector();
  }

  return false;
}

// ============================================================================
// CLI Parsing Helpers
// ============================================================================

/**
 * Parse severity threshold from CLI argument.
 */
export function parseSeverityThreshold(
  value: string | undefined,
  fallback: Severity | "info" = "medium",
): Severity | "info" {
  if (!value) return fallback;
  const lower = value.toLowerCase();
  if (isValidSeverityThreshold(lower)) {
    return lower;
  }
  console.warn(`Invalid severity threshold: ${value}, using ${fallback}`);
  return fallback;
}

/**
 * Parse confidence threshold from CLI argument.
 */
export function parseConfidenceThreshold(
  value: string | undefined,
  fallback: Confidence = "high",
): Confidence {
  if (!value) return fallback;
  const lower = value.toLowerCase();
  if (isValidConfidenceThreshold(lower)) {
    return lower;
  }
  console.warn(`Invalid confidence threshold: ${value}, using ${fallback}`);
  return fallback;
}

// ============================================================================
// Issue Settings
// ============================================================================

/**
 * The issue settings a run uses: the repo's `issues` block laid over
 * DEFAULT_CONFIG.issues field by field. The GitHub issue sink and the ADO
 * work-item sink both read this, so a new setting is added once.
 */
export function resolveIssuesConfig(config: VibeCopConfig) {
  // DEFAULT_CONFIG.issues is always defined in types.ts.
  const defaults = DEFAULT_CONFIG.issues!;
  const issues = config.issues;
  return {
    enabled: issues?.enabled ?? defaults.enabled,
    label: issues?.label ?? defaults.label,
    max_new_per_run: issues?.max_new_per_run ?? defaults.max_new_per_run,
    severity_threshold: issues?.severity_threshold ?? defaults.severity_threshold,
    confidence_threshold:
      issues?.confidence_threshold ?? defaults.confidence_threshold,
    close_resolved: issues?.close_resolved ?? defaults.close_resolved,
    categories: issues?.categories,
    assignees: issues?.assignees ?? defaults.assignees,
  };
}
