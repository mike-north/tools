import { describe, expect, it } from "vitest";
import { buildCli } from "./cli.ts";

describe("mike-north-tools", () => {
  const cli = buildCli();

  it("has examples that parse and validate", () => {
    expect(cli.checkExamples()).toEqual([]);
  });

  it("runs doctor", async () => {
    const out: string[] = [];
    const code = await cli.run(["doctor", "--format", "json"], {
      cwd: process.cwd(),
      env: {},
      isAgent: false,
      stdout: (t) => out.push(t),
      stderr: (t) => out.push(t),
    });
    expect(code).toBe(0);
    expect(JSON.parse(out.join(""))).toMatchObject({
      handedOffFrom: null,
      format: "json",
    });
  });
});
