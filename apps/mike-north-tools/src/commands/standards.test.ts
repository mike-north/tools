/** Exercises the public standards command against real project inputs. */
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildCli } from "../cli.ts";

/** Owns temporary projects and output files so tests can inspect every write. */
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

/** Starts with a valid manifest that lacks the workspace and package manager. */
function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), "standards-check-"));
  roots.push(root);
  writeFileSync(join(root, "package.json"), '{"name":"example"}\n');
  return root;
}

/** Use the installed package's standalone entry point to exercise both adapters. */
const doctorBin = join(
  dirname(
    createRequire(import.meta.url).resolve(
      "@mike-north/standards-doctor/package.json",
    ),
  ),
  "dist",
  "cli.js",
);

/** Pin the subprocess format so terminal detection cannot influence the comparison. */
function personalBin(cwd: string, ...args: string[]) {
  return spawnSync(
    process.execPath,
    [
      "--conditions=@mike-north-tools/source",
      resolve("src/bin.ts"),
      "standards",
      "check",
      ...args,
    ],
    { cwd, encoding: "utf8" },
  );
}

/** Run the standalone adapter with the same Node and working directory. */
function standaloneBin(cwd: string, ...args: string[]) {
  return spawnSync(process.execPath, [doctorBin, ...args], {
    cwd,
    encoding: "utf8",
  });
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

  it("checks the current directory by default even inside a Git repository", () => {
    const root = fixture();
    execFileSync("git", ["init", "-q", root]);
    const nested = join(root, "nested");
    mkdirSync(nested);
    for (const result of [
      personalBin(nested, "--format", "human"),
      standaloneBin(nested),
    ]) {
      expect(result.status).toBe(2);
      expect(result.stdout).toBe("");
      expect(result.stderr).toMatch(/No package\.json at .*[/\\]nested\./);
    }
    writeFileSync(
      join(nested, "package.json"),
      '{"name":"nested","packageManager":"pnpm@10.0.0"}\n',
    );
    writeFileSync(join(nested, "pnpm-workspace.yaml"), "packages: []\n");
    const personal = personalBin(nested, "--root", "..", "--format", "human");
    const standalone = standaloneBin(nested, "..");
    for (const result of [personal, standalone]) {
      expect(result.status).toBe(1);
      expect(result.stdout).toContain("✖ [pnpm-workspace] package.json\n");
      expect(result.stderr).toBe("");
    }
    expect(personal.stdout).toBe(standalone.stdout);
    for (const result of [
      personalBin(nested, "--format", "human"),
      standaloneBin(nested),
    ]) {
      expect(result.status).toBe(0);
      expect(result.stdout).toBe("doctor: no drift found\n");
      expect(result.stderr).toBe("");
    }
  });

  it("matches the standalone exit code and SARIF bytes for an explicit relative root", () => {
    const caller = fixture();
    const root = join(caller, "project # %");
    const member = join(root, "libs", "café # %");
    mkdirSync(member, { recursive: true });
    writeFileSync(
      join(root, "package.json"),
      '{"packageManager":"pnpm@10.0.0"}\n',
    );
    writeFileSync(join(root, "pnpm-workspace.yaml"), "packages: ['libs/*']\n");
    const manifest = '{"name":"member"}\n';
    writeFileSync(join(member, "package.json"), manifest);
    mkdirSync(join(member, "src"));
    const expectedFile = join(caller, "standalone.sarif");
    const standalone = standaloneBin(
      caller,
      "project # %",
      "--sarif",
      expectedFile,
    );
    const personal = personalBin(
      caller,
      "--root",
      "project # %",
      "--format",
      "sarif",
    );
    expect(standalone.status).toBe(1);
    expect(personal.status).toBe(1);
    expect(personal.stderr + standalone.stderr).toBe("");
    expect(personal.stdout).toBe(readFileSync(expectedFile, "utf8"));
    const report = JSON.parse(personal.stdout) as {
      runs: { results: unknown[] }[];
    };
    expect(report.runs[0]?.results).toEqual([
      {
        ruleId: "package-layout",
        level: "error",
        message: {
          text: "member: no tests/ folder. Move the tests into tests/ (a package with no tests yet gets an empty tests/ with a .gitkeep).",
        },
        locations: [
          {
            physicalLocation: {
              artifactLocation: {
                uri: "libs/caf%C3%A9%20%23%20%25/package.json",
                uriBaseId: "%SRCROOT%",
              },
            },
          },
        ],
      },
    ]);
    expect(
      personalBin(caller, "--root", "project # %", "--format", "sarif").stdout,
    ).toBe(personal.stdout);
    expect(readFileSync(join(member, "package.json"), "utf8")).toBe(manifest);
    expect(readdirSync(member).sort()).toEqual(["package.json", "src"]);
  });

  it("keeps malformed input out of SARIF stdout and exits 2", () => {
    const root = fixture();
    writeFileSync(
      join(root, "package.json"),
      '{"standards":{"optOuts":false}}\n',
    );
    const personal = personalBin(root, "--format", "sarif");
    const standalone = standaloneBin(root);
    for (const result of [personal, standalone]) {
      expect(result.status).toBe(2);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain(
        "package.json: invalid standards.optOuts",
      );
    }
  });

  it("quotes control characters in plaintext diagnostics for an invalid root", () => {
    const root = fixture();
    const missing = "missing\n\u001b[2J";
    const result = personalBin(root, "--root", missing, "--format", "human");
    expect(result.status).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("missing\\n\\u001b[2J");
    expect(result.stderr).not.toContain(missing);
  });
});
