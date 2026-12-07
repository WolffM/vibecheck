/**
 * The runner labels actionlint accepts, from the fleet's own published list.
 *
 * actionlint only knows GitHub's hosted runner labels, so every self-hosted
 * fleet label in a `runs-on:` came back as a `runner-label` finding: on
 * 2026-12-07 hadoku-dataplatform#66 (av1-nvenc) and #69 (data-peer, ml-cpu).
 * fleet-manager publishes the labels a job can route on as
 * manifests/runner-labels.json, generated from its capability registry and
 * kept in step with it by a test there. The scan writes actionlint's
 * `self-hosted-runner.labels` from that file each run and never from a copy
 * here, so a new capability needs no vibeCheck change and a label the fleet
 * does not have still fails.
 */
import { spawnSync } from "node:child_process";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { noteToolUnreadable } from "./tool-utils.js";

const FLEET_RUNNER_LABELS_URL =
  "https://raw.githubusercontent.com/WolffM/hadoku-fleet-manager/main/manifests/runner-labels.json";

/** Where actionlint looks for its config, in the order it looks. */
const ACTIONLINT_CONFIGS = [".github/actionlint.yaml", ".github/actionlint.yml"];

/**
 * The actionlint config that accepts every label in fleet-manager's
 * runner-labels.json (`labels`, `implicit`, and `patterns` as globs), or why
 * the manifest is not one.
 */
export function fleetActionlintConfig(manifestJson: string): { yaml: string } | { error: string } {
  let manifest: unknown;
  try {
    manifest = JSON.parse(manifestJson);
  } catch (e) {
    return { error: `runner-labels.json is not JSON (${(e as Error).message})` };
  }
  const field = (key: string): string[] | null => {
    const value = (manifest as Record<string, unknown> | null)?.[key];
    return Array.isArray(value) && value.every((v) => typeof v === "string" && /^[\w*.-]+$/.test(v))
      ? (value as string[])
      : null;
  };
  const labels = field("labels");
  const implicit = field("implicit");
  const patterns = field("patterns");
  if (!labels?.length || !implicit || !patterns) {
    return { error: "runner-labels.json has no labels/implicit/patterns string lists" };
  }
  const all = [...new Set([...labels, ...implicit, ...patterns])];
  return {
    yaml: [
      "# Written by vibeCheck for this scan from hadoku-fleet-manager manifests/runner-labels.json.",
      "self-hosted-runner:",
      "  labels:",
      ...all.map((label) => `    - "${label}"`),
      "",
    ].join("\n"),
  };
}

/** fleet-manager's runner-labels.json, or why it could not be read. */
function fetchFleetRunnerLabels(): { body: string } | { error: string } {
  const result = spawnSync("curl", ["-fsSL", "--retry", "2", "--max-time", "20", FLEET_RUNNER_LABELS_URL], {
    encoding: "utf-8",
    timeout: 90_000,
  });
  if (result.status === 0 && result.stdout) return { body: result.stdout };
  return {
    error: `fetching ${FLEET_RUNNER_LABELS_URL} failed: status=${result.status} ${result.error?.message ?? ""} ${(result.stderr ?? "").trim().slice(0, 200)}`.trim(),
  };
}

/**
 * What the scan did about actionlint's runner labels. `cleanup` takes away a
 * config the scan wrote. `labelsUnknown` is set when no config could be
 * written: actionlint then cannot tell a fleet label from a missing one, so
 * its runner-label findings are not evidence either way.
 */
interface FleetActionlintSetup {
  cleanup: () => void;
  labelsUnknown: boolean;
}

/**
 * Before trunk runs actionlint: write .github/actionlint.yaml with the fleet's
 * runner labels, unless the repo has no workflows or keeps its own actionlint
 * config (its own choice, left as it is).
 */
export function writeFleetActionlintConfig(
  rootPath: string,
  fetchManifest: () => { body: string } | { error: string } = fetchFleetRunnerLabels,
): FleetActionlintSetup {
  const nothing = { cleanup: () => {}, labelsUnknown: false };
  if (!existsSync(join(rootPath, ".github", "workflows"))) return nothing;
  const own = ACTIONLINT_CONFIGS.find((p) => existsSync(join(rootPath, p)));
  if (own) {
    console.log(`  actionlint: the repo's own ${own} stands; fleet runner labels not added`);
    return nothing;
  }
  const fetched = fetchManifest();
  const config = "body" in fetched ? fleetActionlintConfig(fetched.body) : fetched;
  if ("error" in config) {
    noteToolUnreadable("actionlint", undefined, `fleet runner labels unreadable, so runner-label findings are dropped: ${config.error}`);
    return { cleanup: () => {}, labelsUnknown: true };
  }
  const path = join(rootPath, ACTIONLINT_CONFIGS[0]);
  writeFileSync(path, config.yaml);
  console.log(`  actionlint: fleet runner labels written to ${ACTIONLINT_CONFIGS[0]} for this scan`);
  return { cleanup: () => rmSync(path, { force: true }), labelsUnknown: false };
}
