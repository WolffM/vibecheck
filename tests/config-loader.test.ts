import { describe, expect, it } from "vitest";
import { resolveIssuesConfig } from "../src/core/config-loader.js";
import { DEFAULT_CONFIG } from "../src/core/types.js";

describe("resolveIssuesConfig", () => {
  it("falls back to DEFAULT_CONFIG.issues when the repo sets nothing", () => {
    const resolved = resolveIssuesConfig({ version: 1 });
    expect(resolved).toEqual({ ...DEFAULT_CONFIG.issues, categories: undefined });
  });

  it("lays the repo's issue settings over the defaults, categories included", () => {
    const resolved = resolveIssuesConfig({
      version: 1,
      issues: {
        enabled: false,
        label: "custom",
        max_new_per_run: 3,
        severity_threshold: "high",
        confidence_threshold: "medium",
        close_resolved: false,
        categories: ["security"],
      },
    });
    expect(resolved).toMatchObject({
      enabled: false,
      label: "custom",
      max_new_per_run: 3,
      severity_threshold: "high",
      confidence_threshold: "medium",
      close_resolved: false,
      categories: ["security"],
      assignees: DEFAULT_CONFIG.issues!.assignees,
    });
  });
});
