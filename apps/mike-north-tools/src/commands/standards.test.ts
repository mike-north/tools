/** Exercises the public standards command against real project inputs. */
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildCli } from "../cli.ts";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), "standards-check-"));
  roots.push(root);
  writeFileSync(join(root, "package.json"), '{"name":"example"}\n');
  return root;
}

describe("standards check", () => {
  it("passes a compliant project and renders its clean result", async () => {
    const root = fixture();
    writeFileSync(
      join(root, "package.json"),
      '{"name":"example","packageManager":"pnpm@10.0.0"}\n',
    );
    writeFileSync(join(root, "pnpm-workspace.yaml"), "packages: []\n");
    const output: string[] = [];
    const code = await buildCli().run(
      ["standards", "check", "--format", "human"],
      {
        cwd: root,
        env: {},
        isAgent: false,
        stdout: (s) => output.push(s),
        stderr: (s) => output.push(s),
      },
    );
    expect(code).toBe(0);
    expect(output.join("")).toContain("no drift found");
  });

  it("reports real findings as structured data and SARIF without changing the project", async () => {
    const root = fixture();
    const before = readFileSync(join(root, "package.json"), "utf8");
    const run = async (format: string) => {
      const out: string[] = [];
      const code = await buildCli().run(
        ["standards", "check", "--root", root, "--format", format],
        {
          cwd: root,
          env: {},
          isAgent: false,
          stdout: (s) => out.push(s),
          stderr: (s) => out.push(s),
        },
      );
      return { code, output: out.join("") };
    };
    const json = await run("json");
    expect(json.code).toBe(1);
    const report = JSON.parse(json.output) as {
      findings: {
        ruleId: string;
        severity: string;
        location: { file: string };
      }[];
    };
    expect(
      report.findings.find((finding) => finding.ruleId === "pnpm-workspace"),
    ).toMatchObject({ severity: "error", location: { file: "package.json" } });
    const sarif = await run("sarif");
    expect(sarif.code).toBe(1);
    const log = JSON.parse(sarif.output) as {
      version: string;
      runs: { results: { ruleId: string }[] }[];
    };
    expect(log.version).toBe("2.1.0");
    expect(
      log.runs[0]?.results.some((result) => result.ruleId === "pnpm-workspace"),
    ).toBe(true);
    expect(readFileSync(join(root, "package.json"), "utf8")).toBe(before);
    expect((await run("json")).output).toBe(json.output);
  });

  it("runs from a nested directory in a real subprocess and reports invalid roots as errors", () => {
    const root = fixture();
    execFileSync("git", ["init", "-q", root]);
    const nested = join(root, "nested");
    mkdirSync(nested);
    const bin = resolve("src/bin.ts");
    const args = [
      "--conditions=@mike-north-tools/source",
      bin,
      "standards",
      "check",
      "--format",
      "json",
    ];
    const result = spawnSync(process.execPath, args, {
      cwd: nested,
      encoding: "utf8",
    });
    expect(result.status).toBe(1);
    const report = JSON.parse(result.stdout) as {
      findings: { ruleId: string }[];
    };
    expect(
      report.findings.some((finding) => finding.ruleId === "pnpm-workspace"),
    ).toBe(true);
    const bad = spawnSync(process.execPath, [...args, "--root", "missing"], {
      cwd: nested,
      encoding: "utf8",
    });
    expect(bad.status).toBe(2);
  });
});
