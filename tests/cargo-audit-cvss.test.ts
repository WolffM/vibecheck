import { describe, expect, it } from "vitest";
import { cvssBaseScore, parseCargoAuditOutput } from "../src/parsers/rust.js";

describe("cvssBaseScore", () => {
  it("computes CVSS 3.1 base scores from the vector RustSec ships", () => {
    // RUSTSEC-2026-0344 (ruzstd): network DoS, availability high.
    expect(cvssBaseScore("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H")).toBe(
      7.5,
    );
    expect(cvssBaseScore("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H")).toBe(
      9.8,
    );
    expect(cvssBaseScore("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H")).toBe(
      10,
    );
    expect(cvssBaseScore("CVSS:3.1/AV:L/AC:H/PR:L/UI:R/S:U/C:L/I:N/A:N")).toBe(
      2.2,
    );
    expect(cvssBaseScore("CVSS:3.0/AV:N/AC:H/PR:N/UI:N/S:U/C:N/I:N/A:H")).toBe(
      5.9,
    );
    expect(cvssBaseScore("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N")).toBe(
      0,
    );
  });

  it("parses a bare number and leaves anything else to the severity string", () => {
    expect(cvssBaseScore("7.2")).toBe(7.2);
    expect(cvssBaseScore(null)).toBeUndefined();
    expect(cvssBaseScore(undefined)).toBeUndefined();
    expect(
      cvssBaseScore(
        "CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N",
      ),
    ).toBeUndefined();
    expect(cvssBaseScore("CVSS:3.1/AV:N/AC:L")).toBeUndefined();
  });
});

describe("parseCargoAuditOutput severity", () => {
  const vuln = (cvss: string | null) => ({
    advisory: {
      id: "RUSTSEC-2026-0344",
      title: "t",
      description: "d",
      url: "",
      categories: ["denial-of-service"],
      cvss,
    },
    package: { name: "ruzstd", version: "0.8.3" },
  });
  const run = (cvss: string | null) =>
    parseCargoAuditOutput({
      lockfile: { path: "Cargo.lock" },
      vulnerabilities: { list: [vuln(cvss)] },
    } as unknown as Parameters<typeof parseCargoAuditOutput>[0])[0].severity;

  it("maps a vector advisory by its score, never to low by NaN", () => {
    expect(run("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H")).toBe("high");
    expect(run(null)).toBe("medium");
  });
});
