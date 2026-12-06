import { afterEach, describe, expect, it, vi } from "vitest";
import { runIfMain } from "../src/utils/shared.js";

const originalArgv1 = process.argv[1];
afterEach(() => {
  process.argv[1] = originalArgv1;
  vi.restoreAllMocks();
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("runIfMain", () => {
  it("runs main when the module is the script node started with", async () => {
    process.argv[1] = "/repo/src/cli.ts";
    const main = vi.fn();
    runIfMain("file:///repo/src/cli.ts", main);
    await flush();
    expect(main).toHaveBeenCalledOnce();
  });

  it("does not run main when the module was imported", async () => {
    process.argv[1] = "/repo/node_modules/vitest/vitest.mjs";
    const main = vi.fn();
    runIfMain("file:///repo/src/cli.ts", main);
    await flush();
    expect(main).not.toHaveBeenCalled();
  });

  it("prints the failure and exits 1 when main throws", async () => {
    process.argv[1] = "/repo/src/cli.ts";
    const exit = vi
      .spyOn(process, "exit")
      .mockImplementation((() => undefined) as () => never);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    runIfMain("file:///repo/src/cli.ts", async () => {
      throw new Error("boom");
    });
    await flush();
    expect(error).toHaveBeenCalledWith("boom");
    expect(exit).toHaveBeenCalledWith(1);
  });
});
