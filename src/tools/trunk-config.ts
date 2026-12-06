/**
 * What vibeCheck lets trunk run, read from the repo's .trunk/trunk.yaml.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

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

/**
 * Trunk linters a JS repo installs itself, under the npm name trunk installs
 * them by. `trunk init` enables the newest release of each, and trunk then
 * runs it against the repo's own config and plugins (from the repo's
 * node_modules, which the scan workflow installs). A different major breaks
 * there: on 2026-12-06 hadoku-housemodel pinned eslint ^9.39.1 and turned on
 * eslint-plugin-react 7.37.5, and trunk's eslint 10.16.0 crashed on every
 * file ("contextOrFilename.getFilename is not a function", an API ESLint 10
 * removed) while the repo's own eslint 9.39.5 linted it clean.
 */
const REPO_PINNED_TRUNK_LINTERS = ["eslint", "prettier", "stylelint"];

/** One entry under `lint: enabled:`; `line` is its index for a block-list item, null in a flow list. */
interface EnabledEntry {
  name: string;
  line: number | null;
}

/** The entries under `lint: enabled:` in a trunk.yaml. */
function trunkEnabledEntries(trunkYaml: string): EnabledEntry[] {
  const enabled: EnabledEntry[] = [];
  let inLint = false;
  let enabledIndent = -1;
  for (const [index, line] of trunkYaml.split("\n").entries()) {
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
        enabled.push({ name: item[1], line: index });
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
        if (name) enabled.push({ name, line: null });
      }
    }
  }
  return enabled;
}

/** The linter names under `lint: enabled:` in a trunk.yaml, without versions. */
function trunkEnabledLinters(trunkYaml: string): string[] {
  return trunkEnabledEntries(trunkYaml).map((e) => e.name);
}

/**
 * A trunk.yaml `trunk init` wrote, with each REPO_PINNED_TRUNK_LINTERS entry
 * moved to the version the repo has installed (`installed(pkg)`, null when it
 * has none). `pinned` says what moved, as "eslint 10.16.0 -> 9.39.5". Only for
 * a config vibeCheck generated: a repo's own trunk.yaml is its own choice.
 */
export function alignTrunkToRepo(
  trunkYaml: string,
  installed: (pkg: string) => string | null,
): { yaml: string; pinned: string[] } {
  const lines = trunkYaml.split("\n");
  const pinned: string[] = [];
  for (const { name, line } of trunkEnabledEntries(trunkYaml)) {
    if (line === null || !REPO_PINNED_TRUNK_LINTERS.includes(name)) continue;
    const version = installed(name);
    const entry = /^(\s*-\s*)([^@\s#]+)(?:@(\S+))?(.*)$/.exec(lines[line]);
    if (!version || !entry || entry[3] === version) continue;
    lines[line] = `${entry[1]}${name}@${version}${entry[4]}`;
    pinned.push(`${name} ${entry[3] ?? "unversioned"} -> ${version}`);
  }
  return { yaml: lines.join("\n"), pinned };
}

/** The version of `pkg` installed at the repo's root (node_modules/<pkg>), or null. */
export function installedPackageVersion(
  rootPath: string,
  pkg: string,
): string | null {
  const manifest = join(rootPath, "node_modules", pkg, "package.json");
  if (!existsSync(manifest)) return null;
  const { version } = JSON.parse(readFileSync(manifest, "utf-8")) as {
    version?: unknown;
  };
  return typeof version === "string" && /^\d+\.\d+\.\d+/.test(version)
    ? version
    : null;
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
