/**
 * What vibeCheck lets trunk run, read from the repo's .trunk/trunk.yaml.
 */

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
function trunkEnabledLinters(trunkYaml: string): string[] {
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
