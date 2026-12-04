/**
 * Repo Detection Module
 *
 * Inspects the target repository to build a RepoProfile used for
 * automatic tool enablement decisions.
 *
 * Reference: vibeCheck_spec.md section 5.3
 */

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { COMMON_EXCLUDE_DIRS } from "../tools/tool-utils.js";
import type { Language, PackageManager, RepoProfile } from "./types.js";

/**
 * The extensions of every file in the repo: what git tracks (so ignored
 * scratch never counts), or outside git a walk of the tree. Either way, files
 * under build output or vendored dependencies (COMMON_EXCLUDE_DIRS) are not
 * the repo's own. The whole tree, because the code is not always near the
 * root: hadoku-housemodel's Python lives in server/housemodel/ingest/parsers.
 */
function repoFileExtensions(rootPath: string): Set<string> {
  const inGit = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], {
    cwd: rootPath,
    encoding: "utf-8",
  });
  const files =
    inGit.status === 0 && inGit.stdout.trim() === "true"
      ? execFileSync("git", ["ls-files", "-z"], {
          cwd: rootPath,
          encoding: "utf-8",
          maxBuffer: 64 * 1024 * 1024,
        })
          .split("\0")
          .filter((f) => f.length > 0)
      : walk(rootPath, "");
  const excluded = new Set(COMMON_EXCLUDE_DIRS);
  return new Set(
    files
      .filter((f) => !f.split("/").some((part) => excluded.has(part)))
      .map((f) => extname(f)),
  );
}

function walk(rootPath: string, dir: string): string[] {
  const excluded = new Set(COMMON_EXCLUDE_DIRS);
  return readdirSync(join(rootPath, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return excluded.has(entry.name) ? [] : walk(rootPath, path);
    return entry.isFile() ? [path] : [];
  });
}

/**
 * Detect the package manager based on lockfile presence
 */
function detectPackageManager(rootPath: string): PackageManager {
  if (existsSync(join(rootPath, "pnpm-lock.yaml"))) return "pnpm";
  if (
    existsSync(join(rootPath, "bun.lockb")) ||
    existsSync(join(rootPath, "bun.lock"))
  )
    return "bun";
  if (existsSync(join(rootPath, "yarn.lock"))) return "yarn";
  if (existsSync(join(rootPath, "package-lock.json"))) return "npm";
  if (existsSync(join(rootPath, "package.json"))) return "npm"; // default if package.json exists
  return "unknown";
}

/**
 * Detect programming languages present in the repo
 */
async function detectLanguages(rootPath: string): Promise<Language[]> {
  const languages: Language[] = [];
  const extensions = repoFileExtensions(rootPath);

  // TypeScript detection
  const hasTsConfig =
    existsSync(join(rootPath, "tsconfig.json")) ||
    existsSync(join(rootPath, "tsconfig.base.json"));

  // Check package.json for typescript dependency
  let hasTypescriptDep = false;
  const packageJsonPath = join(rootPath, "package.json");
  if (existsSync(packageJsonPath)) {
    try {
      const pkg = JSON.parse(readFileSync(packageJsonPath, "utf-8"));
      hasTypescriptDep =
        pkg.devDependencies?.typescript ||
        pkg.dependencies?.typescript ||
        false;
    } catch {
      // ignore parse errors
    }
  }

  if (hasTsConfig || hasTypescriptDep) {
    languages.push("typescript");
  }

  // JavaScript detection (if package.json exists but no TypeScript)
  if (existsSync(packageJsonPath) && !languages.includes("typescript")) {
    languages.push("javascript");
  }

  // Python detection - check for project files or .py files in key directories
  const hasPythonProject =
    existsSync(join(rootPath, "pyproject.toml")) ||
    existsSync(join(rootPath, "setup.py")) ||
    existsSync(join(rootPath, "requirements.txt")) ||
    existsSync(join(rootPath, "Pipfile"));

  const hasPythonFiles = extensions.has(".py");

  if (hasPythonProject || hasPythonFiles) {
    languages.push("python");
  }

  // Go detection
  if (
    existsSync(join(rootPath, "go.mod")) ||
    existsSync(join(rootPath, "go.sum"))
  ) {
    languages.push("go");
  }

  // Rust detection - check for project files or .rs files in key directories
  const hasRustProject = existsSync(join(rootPath, "Cargo.toml"));

  const hasRustFiles = extensions.has(".rs");

  if (hasRustProject || hasRustFiles) {
    languages.push("rust");
  }

  // Java detection - check for project files or .java files in key directories
  const hasJavaProject =
    existsSync(join(rootPath, "pom.xml")) ||
    existsSync(join(rootPath, "build.gradle")) ||
    existsSync(join(rootPath, "build.gradle.kts"));

  const hasJavaFiles = extensions.has(".java");

  if (hasJavaProject || hasJavaFiles) {
    languages.push("java");
  }

  // Kotlin detection - Gradle Kotlin DSL or .kt source files
  const hasKotlinProject =
    existsSync(join(rootPath, "build.gradle.kts")) ||
    existsSync(join(rootPath, "settings.gradle.kts"));

  const hasKotlinFiles = extensions.has(".kt");

  if (hasKotlinProject || hasKotlinFiles) {
    languages.push("kotlin");
  }

  return languages.length > 0 ? languages : ["other"];
}

/**
 * Detect if the repo is a monorepo and find workspace packages
 */
async function detectMonorepo(rootPath: string): Promise<{
  isMonorepo: boolean;
  workspacePackages: string[];
}> {
  const workspacePackages: string[] = [];

  // Check for pnpm workspace
  if (existsSync(join(rootPath, "pnpm-workspace.yaml"))) {
    // Parse pnpm-workspace.yaml for package patterns
    try {
      const content = readFileSync(
        join(rootPath, "pnpm-workspace.yaml"),
        "utf-8",
      );
      // Simple pattern extraction (packages: - 'apps/*' - 'packages/*')
      const matches = content.match(/['"]([^'"]+)['"]/g);
      if (matches) {
        for (const match of matches) {
          const pattern = match.replace(/['"]/g, "").replace("/*", "");
          const fullPath = join(rootPath, pattern);
          if (existsSync(fullPath)) {
            try {
              const dirs = await readdir(fullPath, { withFileTypes: true });
              for (const dir of dirs) {
                if (dir.isDirectory()) {
                  workspacePackages.push(join(pattern, dir.name));
                }
              }
            } catch {
              // directory doesn't exist or can't be read
            }
          }
        }
      }
    } catch {
      // ignore parse errors
    }
    return { isMonorepo: true, workspacePackages };
  }

  // Check for npm/yarn workspaces in package.json
  const packageJsonPath = join(rootPath, "package.json");
  if (existsSync(packageJsonPath)) {
    try {
      const pkg = JSON.parse(readFileSync(packageJsonPath, "utf-8"));
      if (pkg.workspaces) {
        const patterns = Array.isArray(pkg.workspaces)
          ? pkg.workspaces
          : pkg.workspaces.packages || [];

        for (const pattern of patterns) {
          const basePattern = pattern.replace("/*", "").replace("/**", "");
          const fullPath = join(rootPath, basePattern);
          if (existsSync(fullPath)) {
            try {
              const dirs = await readdir(fullPath, { withFileTypes: true });
              for (const dir of dirs) {
                if (dir.isDirectory()) {
                  workspacePackages.push(join(basePattern, dir.name));
                }
              }
            } catch {
              // directory doesn't exist or can't be read
            }
          }
        }

        if (patterns.length > 0) {
          return { isMonorepo: true, workspacePackages };
        }
      }
    } catch {
      // ignore parse errors
    }
  }

  // Check for Turborepo
  if (existsSync(join(rootPath, "turbo.json"))) {
    // turbo.json usually implies monorepo
    return { isMonorepo: true, workspacePackages };
  }

  // Check for Lerna
  if (existsSync(join(rootPath, "lerna.json"))) {
    return { isMonorepo: true, workspacePackages };
  }

  // Check for Nx
  if (existsSync(join(rootPath, "nx.json"))) {
    // Check for apps/ and libs/ directories
    for (const dir of ["apps", "libs", "packages"]) {
      const fullPath = join(rootPath, dir);
      if (existsSync(fullPath)) {
        try {
          const dirs = await readdir(fullPath, { withFileTypes: true });
          for (const d of dirs) {
            if (d.isDirectory()) {
              workspacePackages.push(join(dir, d.name));
            }
          }
        } catch {
          // ignore
        }
      }
    }
    return { isMonorepo: true, workspacePackages };
  }

  return { isMonorepo: false, workspacePackages: [] };
}

/**
 * Check for presence of various tool configurations
 */
function detectToolConfigs(rootPath: string): {
  hasEslint: boolean;
  hasPrettier: boolean;
  hasTrunk: boolean;
  hasDependencyCruiser: boolean;
  hasKnip: boolean;
  // Python tools
  hasRuff: boolean;
  hasMypy: boolean;
  // Java tools
  hasPmd: boolean;
  hasSpotBugs: boolean;
  // Rust tools
  hasClippy: boolean;
  hasCargoDeny: boolean;
} {
  // ESLint configs (multiple possible names)
  const eslintConfigs = [
    ".eslintrc",
    ".eslintrc.js",
    ".eslintrc.cjs",
    ".eslintrc.mjs",
    ".eslintrc.json",
    ".eslintrc.yml",
    ".eslintrc.yaml",
    "eslint.config.js",
    "eslint.config.mjs",
    "eslint.config.cjs",
  ];
  const hasEslint = eslintConfigs.some((config) =>
    existsSync(join(rootPath, config)),
  );

  // Prettier configs
  const prettierConfigs = [
    ".prettierrc",
    ".prettierrc.js",
    ".prettierrc.cjs",
    ".prettierrc.mjs",
    ".prettierrc.json",
    ".prettierrc.yml",
    ".prettierrc.yaml",
    ".prettierrc.toml",
    "prettier.config.js",
    "prettier.config.mjs",
    "prettier.config.cjs",
  ];
  const hasPrettier = prettierConfigs.some((config) =>
    existsSync(join(rootPath, config)),
  );

  // Trunk
  const hasTrunk = existsSync(join(rootPath, ".trunk", "trunk.yaml"));

  // dependency-cruiser
  const depCruiserConfigs = [
    ".dependency-cruiser.js",
    ".dependency-cruiser.cjs",
    ".dependency-cruiser.mjs",
    ".dependency-cruiser.json",
  ];
  const hasDependencyCruiser = depCruiserConfigs.some((config) =>
    existsSync(join(rootPath, config)),
  );

  // Knip
  const knipConfigs = [
    "knip.json",
    "knip.jsonc",
    ".knip.json",
    ".knip.jsonc",
    "knip.ts",
    "knip.js",
  ];
  const hasKnip = knipConfigs.some((config) =>
    existsSync(join(rootPath, config)),
  );

  // Ruff (Python linter)
  const ruffConfigs = ["ruff.toml", ".ruff.toml"];
  // Also check pyproject.toml for [tool.ruff] section
  let hasRuffInPyproject = false;
  const pyprojectPath = join(rootPath, "pyproject.toml");
  if (existsSync(pyprojectPath)) {
    try {
      const content = readFileSync(pyprojectPath, "utf-8");
      hasRuffInPyproject = content.includes("[tool.ruff]");
    } catch {
      // ignore
    }
  }
  const hasRuff =
    ruffConfigs.some((config) => existsSync(join(rootPath, config))) ||
    hasRuffInPyproject;

  // Mypy (Python type checker)
  const mypyConfigs = ["mypy.ini", ".mypy.ini"];
  // Also check pyproject.toml for [tool.mypy] and setup.cfg for [mypy]
  let hasMypyInPyproject = false;
  let hasMypyInSetupCfg = false;
  if (existsSync(pyprojectPath)) {
    try {
      const content = readFileSync(pyprojectPath, "utf-8");
      hasMypyInPyproject = content.includes("[tool.mypy]");
    } catch {
      // ignore
    }
  }
  const setupCfgPath = join(rootPath, "setup.cfg");
  if (existsSync(setupCfgPath)) {
    try {
      const content = readFileSync(setupCfgPath, "utf-8");
      hasMypyInSetupCfg = content.includes("[mypy]");
    } catch {
      // ignore
    }
  }
  const hasMypy =
    mypyConfigs.some((config) => existsSync(join(rootPath, config))) ||
    hasMypyInPyproject ||
    hasMypyInSetupCfg;

  // PMD (Java static analysis)
  const pmdConfigs = ["pmd-ruleset.xml", "ruleset.xml", "pmd.xml", ".pmd"];
  const hasPmd = pmdConfigs.some((config) =>
    existsSync(join(rootPath, config)),
  );

  // SpotBugs (Java bytecode analyzer)
  const spotbugsConfigs = [
    "spotbugs-exclude.xml",
    "spotbugs-include.xml",
    "spotbugs.xml",
    "findbugs-exclude.xml", // Legacy name
  ];
  const hasSpotBugs = spotbugsConfigs.some((config) =>
    existsSync(join(rootPath, config)),
  );

  // Clippy (Rust linter)
  const clippyConfigs = ["clippy.toml", ".clippy.toml"];
  // Also check Cargo.toml for [lints.clippy] section
  let hasClippyInCargo = false;
  const cargoTomlPath = join(rootPath, "Cargo.toml");
  if (existsSync(cargoTomlPath)) {
    try {
      const content = readFileSync(cargoTomlPath, "utf-8");
      hasClippyInCargo = content.includes("[lints.clippy]") || content.includes("[workspace.lints.clippy]");
    } catch {
      // ignore
    }
  }
  const hasClippy =
    clippyConfigs.some((config) => existsSync(join(rootPath, config))) ||
    hasClippyInCargo;

  // cargo-deny (Rust dependency linter)
  const cargoDenyConfigs = ["deny.toml", ".deny.toml"];
  const hasCargoDeny = cargoDenyConfigs.some((config) =>
    existsSync(join(rootPath, config)),
  );

  return {
    hasEslint,
    hasPrettier,
    hasTrunk,
    hasDependencyCruiser,
    hasKnip,
    hasRuff,
    hasMypy,
    hasPmd,
    hasSpotBugs,
    hasClippy,
    hasCargoDeny,
  };
}

// ============================================================================
// Repo Age (audit young-repo mode)
// ============================================================================

export interface RepoAgeProfile {
  commitCount: number;
  /** Whole days between first commit and the audit anchor commit. */
  historyDays: number;
  /** History < 90 days or < 200 commits — the audit's young-repo mode. */
  youngRepo: boolean;
}

const YOUNG_REPO_MAX_DAYS = 90;
const YOUNG_REPO_MAX_COMMITS = 200;

/**
 * Classify repo age from history facts. Pure: callers (the audit's git
 * substrate) supply dates so the same SHA always classifies identically.
 */
export function classifyRepoAge(
  commitCount: number,
  firstCommitDate: string,
  anchorDate: string,
): RepoAgeProfile {
  const historyDays = Math.max(
    0,
    Math.floor(
      (Date.parse(anchorDate) - Date.parse(firstCommitDate)) /
        (24 * 60 * 60 * 1000),
    ),
  );
  return {
    commitCount,
    historyDays,
    youngRepo:
      historyDays < YOUNG_REPO_MAX_DAYS || commitCount < YOUNG_REPO_MAX_COMMITS,
  };
}

/**
 * Main detection function - builds complete RepoProfile
 */
export async function detectRepo(
  rootPath: string = process.cwd(),
): Promise<RepoProfile> {
  const resolvedPath = resolve(rootPath);

  const languages = await detectLanguages(resolvedPath);
  const packageManager = detectPackageManager(resolvedPath);
  const { isMonorepo, workspacePackages } = await detectMonorepo(resolvedPath);
  const toolConfigs = detectToolConfigs(resolvedPath);

  return {
    languages,
    packageManager,
    isMonorepo,
    workspacePackages,
    hasTypeScript: languages.includes("typescript"),
    hasEslint: toolConfigs.hasEslint,
    hasPrettier: toolConfigs.hasPrettier,
    hasTrunk: toolConfigs.hasTrunk,
    hasDependencyCruiser: toolConfigs.hasDependencyCruiser,
    hasKnip: toolConfigs.hasKnip,
    rootPath: resolvedPath,
    // Python/Java detection
    hasPython: languages.includes("python"),
    hasJava: languages.includes("java"),
    hasKotlin: languages.includes("kotlin"),
    hasRuff: toolConfigs.hasRuff,
    hasMypy: toolConfigs.hasMypy,
    hasPmd: toolConfigs.hasPmd,
    hasSpotBugs: toolConfigs.hasSpotBugs,
    // Rust detection
    hasRust: languages.includes("rust"),
    hasClippy: toolConfigs.hasClippy,
    hasCargoDeny: toolConfigs.hasCargoDeny,
  };
}

/**
 * CLI entry point
 */
async function main() {
  const rootPath = process.argv[2] || process.cwd();
  const profile = await detectRepo(rootPath);
  console.log(JSON.stringify(profile, null, 2));
}

// Run if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(console.error);
}
