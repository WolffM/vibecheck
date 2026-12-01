/**
 * vibeCheck Core Types
 *
 * Central type definitions for the static analysis pipeline.
 * Reference: vibeCheck_spec.md sections 5, 6, 7
 */

// ============================================================================
// Configuration Types (vibecheck.yml schema)
// ============================================================================

export type Cadence = "daily" | "weekly" | "monthly";
type ToolEnablement = "auto" | boolean | Cadence;
export type Severity = "info" | "low" | "medium" | "high" | "critical";
export type Confidence = "low" | "medium" | "high";
export type AutofixLevel = "none" | "safe" | "requires_review";
export type Layer = "code" | "architecture" | "system" | "security";

// Merge strategy for grouping findings into issues
export type MergeStrategy =
  | "none"
  | "same-file"
  | "same-rule"
  | "same-tool"
  | "same-linter"
  | "same-file-tool";

/** Default merge strategy - single source of truth for all configs */
export const DEFAULT_MERGE_STRATEGY: MergeStrategy = "same-file-tool";

interface ToolConfig {
  enabled: ToolEnablement;
  [key: string]: unknown;
}

// TscConfig has no extra fields; it just inherits `enabled` from ToolConfig.
type TscConfig = ToolConfig;

interface EslintConfig extends ToolConfig {
  config_path?: string;
}

interface PrettierConfig extends ToolConfig {
  config_path?: string;
}

interface JscpdConfig extends ToolConfig {
  min_tokens?: number;
  threshold?: number; // percent duplication threshold
}

interface DependencyCruiserConfig extends ToolConfig {
  config_path?: string;
}

interface KnipConfig extends ToolConfig {
  config_path?: string;
}

interface OpengrepConfig extends ToolConfig {
  config_path?: string; // Path to local opengrep rules
}

// Python tool configs
interface RuffConfig extends ToolConfig {
  config_path?: string;
  select?: string[]; // Rule selection
  ignore?: string[]; // Rules to ignore
}

interface MypyConfig extends ToolConfig {
  config_path?: string;
  strict?: boolean;
}

interface BanditConfig extends ToolConfig {
  config_path?: string;
  confidence?: "low" | "medium" | "high";
  severity?: "low" | "medium" | "high";
}

interface VultureConfig extends ToolConfig {
  min_confidence?: number; // 0-100, default 60
  exclude?: string[]; // Patterns to exclude
}

// Java tool configs
interface PmdConfig extends ToolConfig {
  config_path?: string;
  rulesets?: string[]; // PMD rulesets to use
}

interface SpotBugsConfig extends ToolConfig {
  config_path?: string;
  effort?: "min" | "default" | "max";
  threshold?: "low" | "medium" | "high";
}

// Rust tool configs
interface ClippyConfig extends ToolConfig {
  config_path?: string;
  all_features?: boolean; // Enable all features
  all_targets?: boolean; // Check all targets
}

// CargoAuditConfig has no extra fields beyond the shared ToolConfig.
type CargoAuditConfig = ToolConfig;

interface CargoDenyConfig extends ToolConfig {
  config_path?: string;
  checks?: ("advisories" | "bans" | "licenses" | "sources")[]; // Which checks to run
}

export interface ToolsConfig {
  tsc?: TscConfig;
  eslint?: EslintConfig;
  prettier?: PrettierConfig;
  jscpd?: JscpdConfig;
  dependency_cruiser?: DependencyCruiserConfig;
  knip?: KnipConfig;
  opengrep?: OpengrepConfig;
  /** @deprecated Legacy alias for opengrep (vibeCheck used Semgrep before v-next) */
  semgrep?: OpengrepConfig;
  // Python tools
  ruff?: RuffConfig;
  mypy?: MypyConfig;
  bandit?: BanditConfig;
  vulture?: VultureConfig;
  // Java tools
  pmd?: PmdConfig;
  spotbugs?: SpotBugsConfig;
  // Rust tools
  clippy?: ClippyConfig;
  cargo_audit?: CargoAuditConfig;
  cargo_deny?: CargoDenyConfig;
}

export interface TrunkConfig {
  enabled: boolean;
  arguments: string;
  extra_args?: string[];
}

export interface ScheduleConfig {
  cadence: Cadence;
  deep_scan?: boolean;
}

/**
 * The finding categories that get a GitHub issue (src/github/issue-categories.ts
 * maps each tool's findings onto them). Defined here, in the leaf module, so the
 * config type can name them without importing the issue layer.
 */
export const ISSUE_CATEGORIES = [
  "security",
  "secrets",
  "vulnerable-deps",
  "dead-code",
  "duplicate-code",
  "circular-imports",
  "workflow-config",
] as const;

export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];

export interface IssuesConfig {
  enabled: boolean;
  label: string;
  max_new_per_run: number;
  severity_threshold: Severity | "info";
  confidence_threshold: Confidence;
  close_resolved: boolean;
  /** Finding categories that get an issue; defaults to every IssueCategory. */
  categories?: IssueCategory[];
  assignees?: string[];
  project?: string | null;
}

export interface OutputConfig {
  sarif: boolean;
  llm_json: boolean;
  artifact_retention_days: number;
}

export interface LlmConfig {
  agent_hint: string;
  pr_branch_prefix: string;
}

/**
 * Autofix command configuration for a single tool.
 * Can override built-in commands or define new ones.
 */
export interface AutofixToolConfig {
  /** Command to run (e.g., "eslint", "ruff") */
  command: string;
  /** Arguments before file paths (e.g., ["--fix"]) */
  args: string[];
  /** Use npx to run command */
  useNpx?: boolean;
  /** Description for PR */
  description?: string;
}

/**
 * Autofix configuration section.
 * Maps tool names to autofix commands, or false to disable.
 */
export interface AutofixConfig {
  [tool: string]: Partial<AutofixToolConfig> | false;
}

export interface AuditLaneConfig {
  enabled?: boolean;
}

export interface AuditDuplicationLaneConfig extends AuditLaneConfig {
  min_lines?: number;
}

export interface AuditLanesConfig {
  size?: AuditLaneConfig;
  arrival?: AuditLaneConfig;
  deadcode?: AuditLaneConfig;
  duplication?: AuditDuplicationLaneConfig;
  smells?: AuditLaneConfig;
  consistency?: AuditLaneConfig;
}

export interface AuditConfig {
  enabled?: boolean;
  dynamic_tests?: boolean;
  report_channel?: "issue" | "pr";
  max_report_items?: number;
  /** Ascending code-line boundaries for size tiers 1/2/3. */
  size_tiers?: number[];
  /** Extra excluded path prefixes (e.g. "backend/custom_nodes"). */
  exclude?: string[];
  /**
   * Directories holding the JS/TS project(s) knip and type-coverage
   * should run from (e.g. ["frontend"]). Defaults to auto-discovery of
   * tracked package.json locations when the repo root has none.
   */
  js_roots?: string[];
  /**
   * Findings-PR lifecycle. "episodic" (default): a batch PR opens only
   * when new findings fired since the last acknowledged (closed) one.
   * "never": deliver via the data branch and living issue only.
   */
  data_pr?: "episodic" | "never";
  /**
   * Globs for files that are reachable by a mechanism no detector can
   * see — convention-loaded plugins, hook directories, anything a
   * program outside this repo loads. Declared entry points are exempt
   * from orphan and dead-surface claims.
   */
  entry_points?: string[];
  lanes?: AuditLanesConfig;
}

export interface VibeCopConfig {
  version: number;
  schedule?: ScheduleConfig;
  trunk?: TrunkConfig;
  tools?: ToolsConfig;
  issues?: IssuesConfig;
  output?: OutputConfig;
  llm?: LlmConfig;
  autofix?: AutofixConfig;
  audit?: AuditConfig;
}

/**
 * Default configuration values
 */
export const DEFAULT_CONFIG: VibeCopConfig = {
  version: 1,
  issues: {
    enabled: true,
    label: "vibeCheck",
    max_new_per_run: 25,
    severity_threshold: "info",
    confidence_threshold: "low",
    close_resolved: true, // Auto-close issues when findings are resolved
    assignees: [],
  },
  llm: {
    agent_hint: "codex",
    pr_branch_prefix: "vibecheck/fix-",
  },
};

// ============================================================================
// Repo Detection Types
// ============================================================================

export type Language =
  | "typescript"
  | "javascript"
  | "python"
  | "go"
  | "rust"
  | "java"
  | "kotlin"
  | "other";
export type PackageManager = "npm" | "yarn" | "pnpm" | "bun" | "unknown";

export interface RepoProfile {
  languages: Language[];
  packageManager: PackageManager;
  isMonorepo: boolean;
  workspacePackages: string[];
  hasTypeScript: boolean;
  hasEslint: boolean;
  hasPrettier: boolean;
  hasTrunk: boolean;
  hasDependencyCruiser: boolean;
  hasKnip: boolean;
  rootPath: string;
  // Python/Java/Kotlin detection
  hasPython: boolean;
  hasJava: boolean;
  hasKotlin: boolean;
  hasRuff: boolean;
  hasMypy: boolean;
  hasPmd: boolean;
  hasSpotBugs: boolean;
  // Rust detection
  hasRust: boolean;
  hasClippy: boolean;
  hasCargoDeny: boolean;
}

// ============================================================================
// Finding Types (internal model)
// ============================================================================

export interface Location {
  path: string;
  startLine: number;
  startColumn?: number;
  endLine?: number;
  endColumn?: number;
}

export interface Evidence {
  snippet?: string;
  links?: string[];
}

export interface SuggestedFix {
  goal: string;
  steps: string[];
  acceptance: string[];
}

/** Known tool names with autocomplete support */
export type KnownToolName =
  // JavaScript/TypeScript
  | "eslint"
  | "tsc"
  | "prettier"
  | "jscpd"
  | "dependency-cruiser"
  | "knip"
  // Python
  | "ruff"
  | "mypy"
  | "bandit"
  | "vulture"
  // Java
  | "pmd"
  | "spotbugs"
  // Kotlin
  | "detekt"
  // Rust
  | "clippy"
  | "cargo-audit"
  | "cargo-deny"
  // Security
  | "opengrep"
  // Trunk meta-linter (and common sub-linters)
  | "trunk"
  | "markdownlint"
  | "yamllint"
  | "shellcheck"
  | "checkov"
  | "osv-scanner"
  | "trivy"
  | "actionlint"
  | "gitleaks"
  | "hadolint"
  | "sqlfluff"
  // Catch-all for unknown linters
  | "custom";

/** Tool name - can be any known tool or a custom string */
export type ToolName = KnownToolName | string;

export interface Finding {
  fingerprint: string;
  layer: Layer;
  tool: ToolName;
  ruleId: string;
  title: string;
  message: string;
  severity: Severity;
  confidence: Confidence;
  autofix: AutofixLevel;
  locations: Location[];
  evidence?: Evidence;
  suggestedFix?: SuggestedFix;
  labels: string[];
  // Internal tracking
  rawOutput?: unknown;
}

// ============================================================================
// LLM JSON Output Types (results.llm.json)
// ============================================================================

export interface RepoInfo {
  owner: string;
  name: string;
  defaultBranch: string;
  commit: string;
}

/** Result of a single tool execution */
export interface ToolResult {
  name: string;
  status: "success" | "failed" | "skipped";
  findingsCount: number;
  skipReason?: string;
}

export interface LlmJsonSummary {
  totalFindings: number; // Raw count before deduplication/merging
  uniqueFindings: number; // After deduplication
  mergedFindings: number; // After merging (used for issues)
  highConfidence: number;
  actionable: number;
  bySeverity: Record<Severity, number>;
  byTool: Record<string, number>;
  // Suppressed findings (below severity/confidence threshold)
  suppressed?: {
    bySeverity: Record<Severity, number>;
    total: number;
  };
  // Tool execution stats
  toolsRun?: {
    total: number;
    successful: number;
    failed: number;
    skipped: number;
    details: ToolResult[];
  };
  // Issue stats (populated after issue processing)
  issuesCreated?: number;
  issuesUpdated?: number;
  issuesClosed?: number;
}

export interface LlmJsonOutput {
  version: number;
  repo: RepoInfo;
  generatedAt: string;
  profile: Pick<RepoProfile, "isMonorepo" | "languages" | "packageManager">;
  summary: LlmJsonSummary;
  findings: Omit<Finding, "rawOutput">[];
}

// ============================================================================
// SARIF Types (subset of SARIF 2.1.0)
// ============================================================================

export interface SarifMessage {
  text: string;
}

interface SarifArtifactLocation {
  uri: string;
  uriBaseId?: string;
}

interface SarifRegion {
  startLine: number;
  startColumn?: number;
  endLine?: number;
  endColumn?: number;
}

interface SarifPhysicalLocation {
  artifactLocation: SarifArtifactLocation;
  region?: SarifRegion;
}

export interface SarifLocation {
  physicalLocation: SarifPhysicalLocation;
}

export interface SarifResult {
  ruleId: string;
  level: "none" | "note" | "warning" | "error";
  message: SarifMessage;
  locations: SarifLocation[];
  fingerprints?: Record<string, string>;
  properties?: {
    confidence?: Confidence;
    autofix?: AutofixLevel;
    layer?: Layer;
    [key: string]: unknown;
  };
}

export interface SarifRule {
  id: string;
  name?: string;
  shortDescription?: SarifMessage;
  fullDescription?: SarifMessage;
  helpUri?: string;
  defaultConfiguration?: {
    level?: "none" | "note" | "warning" | "error";
  };
  properties?: Record<string, unknown>;
}

interface SarifToolDriver {
  name: string;
  version?: string;
  informationUri?: string;
  rules?: SarifRule[];
}

export interface SarifTool {
  driver: SarifToolDriver;
}

export interface SarifInvocation {
  executionSuccessful: boolean;
  commandLine?: string;
  startTimeUtc?: string;
  endTimeUtc?: string;
  workingDirectory?: SarifArtifactLocation;
}

export interface SarifRun {
  tool: SarifTool;
  invocations?: SarifInvocation[];
  results: SarifResult[];
}

export interface SarifLog {
  version: "2.1.0";
  $schema: string;
  runs: SarifRun[];
}

// ============================================================================
// GitHub Issue Types
// ============================================================================

export interface IssueMetadata {
  fingerprint: string;
  lastSeenRun: number;
  consecutiveMisses: number;
}

export interface ExistingIssue {
  number: number;
  title: string;
  body: string;
  state: "open" | "closed";
  labels: string[];
  metadata?: IssueMetadata;
}

export interface IssueCreateParams {
  title: string;
  body: string;
  labels: string[];
  assignees?: string[];
}

export interface IssueUpdateParams {
  number: number;
  title?: string;
  body?: string;
  labels?: string[];
  state?: "open" | "closed";
}

// ============================================================================
// Tool Output Types (raw outputs from various tools)
// ============================================================================

export interface TscDiagnostic {
  file: string;
  line: number;
  column: number;
  code: number;
  message: string;
}

export interface JscpdClone {
  format: string;
  lines: number;
  tokens: number;
  firstFile: {
    name: string;
    start: number;
    end: number;
    startLoc: { line: number; column: number };
    endLoc: { line: number; column: number };
  };
  secondFile: {
    name: string;
    start: number;
    end: number;
    startLoc: { line: number; column: number };
    endLoc: { line: number; column: number };
  };
  fragment?: string;
}

export interface JscpdOutput {
  duplicates: JscpdClone[];
  statistics: {
    total: {
      lines: number;
      tokens: number;
      sources: number;
      clones: number;
      duplicatedLines: number;
      duplicatedTokens: number;
      percentage: number;
    };
  };
}

// ============================================================================
// Run Context (passed through the pipeline)
// ============================================================================

export interface RunContext {
  repo: RepoInfo;
  profile: RepoProfile;
  config: VibeCopConfig;
  cadence: Cadence;
  runNumber: number;
  workspacePath: string;
  outputDir: string;
}
