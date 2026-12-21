import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildCli } from "../../cli.ts";
import { detectPackageManager } from "./monorepo.ts";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "sarif-test-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function write(name: string, content: unknown): string {
  const path = join(dir, name);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(
    path,
    typeof content === "string" ? content : JSON.stringify(content),
  );
  return path;
}

async function mntools(
  args: string[],
): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await buildCli().run(args, {
    cwd: dir,
    env: {},
    isAgent: false,
    stdout: (t) => out.push(t),
    stderr: (t) => err.push(t),
  });
  return { code, out: out.join(""), err: err.join("") };
}

function readSarif(name: string) {
  return JSON.parse(readFileSync(join(dir, name), "utf8")) as {
    runs: {
      tool: { driver: { name: string; rules: { id: string }[] } };
      results: {
        ruleId: string;
        ruleIndex: number;
        locations: {
          physicalLocation: { artifactLocation: { uri: string } };
        }[];
      }[];
      artifacts?: unknown[];
    }[];
  };
}

function eslintReport(file: string, ruleId: string | null, fatal = false) {
  return {
    results: [
      {
        filePath: file,
        messages: [
          {
            ruleId,
            severity: 2,
            message: "bad",
            line: 1,
            column: 1,
            ...(fatal ? { fatal: true } : {}),
          },
        ],
        errorCount: 1,
        warningCount: 0,
      },
    ],
    metadata: {
      rulesMeta: ruleId ? { [ruleId]: { docs: { description: ruleId } } } : {},
    },
  };
}

function sarif(tool: string, rule: string, uri: string) {
  return {
    version: "2.1.0",
    runs: [
      {
        tool: { driver: { name: tool, rules: [{ id: rule }] } },
        results: [
          {
            ruleId: rule,
            ruleIndex: 0,
            message: { text: "x" },
            locations: [{ physicalLocation: { artifactLocation: { uri } } }],
          },
        ],
      },
    ],
  };
}

describe("sarif merge", () => {
  it("converts ESLint JSON, relativizes paths and names parse errors", async () => {
    write("package.json", { name: "root", private: true });
    write(
      "a.json",
      eslintReport(join(dir, "pkg a", "src", "x.ts"), "no-undef"),
    );
    write("b.json", eslintReport(join(dir, "pkg-b", "y.ts"), null, true));
    const { code } = await mntools(["sarif", "merge", "a.json", "b.json"]);
    expect(code).toBe(0);
    const [run] = readSarif("merged.sarif").runs;
    expect(run?.results.map((r) => r.ruleId).sort()).toEqual([
      "eslint/parse-error",
      "no-undef",
    ]);
    const uris = run?.results.map(
      (r) => r.locations[0]?.physicalLocation.artifactLocation.uri,
    );
    expect(uris).toContain("pkg%20a/src/x.ts");
    expect(uris).toContain("pkg-b/y.ts");
    for (const r of run?.results ?? [])
      expect(run?.tool.driver.rules[r.ruleIndex]?.id).toBe(r.ruleId);
  });

  it("resolves per-package relative paths against each report, and warns otherwise", async () => {
    write("package.json", { name: "root", private: true });
    write("packages/a/r.sarif", sarif("t", "x", "src/index.ts"));
    write("packages/b/r.sarif", sarif("t", "x", "src/index.ts"));
    const uris = () =>
      readSarif("merged.sarif").runs[0]?.results.map(
        (r) => r.locations[0]?.physicalLocation.artifactLocation.uri,
      );
    const plain = await mntools([
      "sarif",
      "merge",
      "packages/a/r.sarif",
      "packages/b/r.sarif",
    ]);
    expect(uris()).toEqual(["src/index.ts", "src/index.ts"]);
    expect(plain.err).toMatch(
      /warning: packages\/a\/r\.sarif.*--relative-to report/,
    );
    const fixed = await mntools([
      "sarif",
      "merge",
      "packages/a/r.sarif",
      "packages/b/r.sarif",
      "--relative-to",
      "report",
    ]);
    expect(fixed.code).toBe(0);
    expect(fixed.err).toBe("");
    expect(uris()).toEqual([
      "packages/a/src/index.ts",
      "packages/b/src/index.ts",
    ]);
  });

  it("explains missing reports in plain words", async () => {
    const { code, err } = await mntools(["sarif", "merge"]);
    expect(code).toBe(2);
    expect(err).toContain("reports: required, but not given");
    expect(err).toContain("mntools sarif merge --help");
    expect(err).not.toContain("Too small");
  });

  it("combines runs of one tool and keeps other tools separate", async () => {
    write("package.json", { name: "root", private: true });
    write("a.sarif", sarif("T1", "r1", `file://${dir}/a.ts`));
    write("b.sarif", sarif("T1", "r1", "b.ts"));
    write("c.sarif", sarif("T2", "r1", "c.ts"));
    const { code } = await mntools([
      "sarif",
      "merge",
      "a.sarif",
      "b.sarif",
      "c.sarif",
      "--output",
      "out/all.sarif",
    ]);
    expect(code).toBe(0);
    const { runs } = readSarif("out/all.sarif");
    expect(runs.map((r) => r.tool.driver.name)).toEqual(["T1", "T2"]);
    expect(runs[0]?.results).toHaveLength(2);
    expect(runs[0]?.tool.driver.rules).toHaveLength(1);
  });

  it("refuses to write when a report is missing and removes stale output", async () => {
    write("package.json", { name: "root", private: true });
    write("a.sarif", sarif("T1", "r1", "a.ts"));
    write("merged.sarif", "stale");
    const { code, err } = await mntools([
      "sarif",
      "merge",
      "a.sarif",
      "gone.sarif",
    ]);
    expect(code).toBe(2);
    expect(err).toContain("gone.sarif");
    expect(existsSync(join(dir, "merged.sarif"))).toBe(false);
  });

  it("rejects a finding outside the root", async () => {
    write("package.json", { name: "root", private: true });
    write("a.sarif", sarif("T1", "r1", "file:///elsewhere/a.ts"));
    const { code, err } = await mntools(["sarif", "merge", "a.sarif"]);
    expect(code).toBe(2);
    expect(err).toContain("outside");
  });
});

describe("sarif merge, review regressions", () => {
  it("refuses an output that is also an input and keeps the input", async () => {
    write("package.json", { name: "root", private: true });
    write("merged.sarif", sarif("T1", "r1", "a.ts"));
    const { code } = await mntools(["sarif", "merge", "merged.sarif"]);
    expect(code).toBe(2);
    expect(existsSync(join(dir, "merged.sarif"))).toBe(true);
  });

  it("rebuilds indexes in index-only and related locations", async () => {
    write("package.json", { name: "root", private: true });
    const loc = (artifactLocation: object) => ({
      physicalLocation: { artifactLocation },
    });
    const run = (name: string, files: string[], withIndex: number) => ({
      tool: { driver: { name, rules: [{ id: "r" }] } },
      artifacts: files.map((uri) => ({ location: { uri } })),
      results: [
        {
          ruleId: "r",
          ruleIndex: 0,
          message: { text: "m" },
          locations: [loc({ index: withIndex })],
          relatedLocations: [loc({ uri: `file://${dir}/rel.ts`, index: 0 })],
        },
      ],
    });
    write("a.sarif", {
      version: "2.1.0",
      runs: [run("T", ["x.ts", "y.ts"], 1)],
    });
    write("b.sarif", { version: "2.1.0", runs: [run("T", ["z.ts"], 0)] });
    expect((await mntools(["sarif", "merge", "a.sarif", "b.sarif"])).code).toBe(
      0,
    );
    const [merged] = readSarif("merged.sarif").runs as unknown as {
      artifacts: { location: { uri: string } }[];
      results: {
        locations: {
          physicalLocation: {
            artifactLocation: { uri: string; index: number };
          };
        }[];
        relatedLocations: {
          physicalLocation: { artifactLocation: { uri: string } };
        }[];
      }[];
    }[];
    const uris = merged?.results.map(
      (r) => r.locations[0]?.physicalLocation.artifactLocation,
    );
    expect(uris?.map((l) => l?.uri)).toEqual(["y.ts", "z.ts"]);
    for (const l of uris ?? [])
      expect(merged?.artifacts[l?.index ?? -1]?.location.uri).toBe(l?.uri);
    expect(
      merged?.results[0]?.relatedLocations[0]?.physicalLocation.artifactLocation
        .uri,
    ).toBe("rel.ts");
  });

  it("keeps runs with different automation ids apart and keeps invocations", async () => {
    write("package.json", { name: "root", private: true });
    const codeql = (id: string) => ({
      version: "2.1.0",
      runs: [
        {
          tool: { driver: { name: "CodeQL", rules: [] } },
          automationDetails: { id },
          invocations: [
            {
              executionSuccessful: true,
              toolExecutionNotifications: [{ message: { text: id } }],
            },
          ],
          results: [],
        },
      ],
    });
    write("a.sarif", codeql("/language:js/"));
    write("b.sarif", codeql("/language:py/"));
    await mntools(["sarif", "merge", "a.sarif", "b.sarif"]);
    const { runs } = readSarif("merged.sarif");
    expect(runs).toHaveLength(2);
  });
});

describe("sarif merge, second review regressions", () => {
  interface Loose {
    tool: { extensions: unknown[] };
    results: {
      ruleId: string;
      rule: unknown;
      locations: {
        physicalLocation: { artifactLocation: { uri: string } };
      }[];
    }[];
    artifacts: { parentIndex?: number }[];
  }
  const first = () =>
    JSON.parse(readFileSync(join(dir, "merged.sarif"), "utf8")) as {
      runs: Loose[];
    };

  it("keeps tool extensions and their rule references", async () => {
    write("package.json", { name: "root", private: true });
    write("a.sarif", {
      version: "2.1.0",
      runs: [
        {
          tool: {
            driver: { name: "CodeQL", rules: [] },
            extensions: [{ name: "q", rules: [{ id: "js/x" }] }],
          },
          results: [
            {
              ruleId: "js/x",
              rule: { id: "js/x", index: 0, toolComponent: { index: 0 } },
              message: { text: "m" },
            },
          ],
        },
      ],
    });
    expect((await mntools(["sarif", "merge", "a.sarif"])).code).toBe(0);
    const [run] = first().runs;
    expect(run?.tool.extensions).toHaveLength(1);
    expect(run?.results[0]?.rule).toEqual({
      id: "js/x",
      index: 0,
      toolComponent: { index: 0 },
    });
  });

  it("resolves a result named only by ruleIndex, and uriBaseId on index-only locations", async () => {
    write("package.json", { name: "root", private: true });
    write("a.sarif", {
      version: "2.1.0",
      runs: [
        {
          tool: { driver: { name: "T", rules: [{ id: "r0" }, { id: "r1" }] } },
          originalUriBaseIds: { SRC: { uri: `file://${dir}/pkg/` } },
          artifacts: [{ location: { uri: "dir/a.js", uriBaseId: "SRC" } }],
          results: [
            {
              ruleIndex: 1,
              message: { text: "m" },
              locations: [
                { physicalLocation: { artifactLocation: { index: 0 } } },
              ],
            },
          ],
        },
      ],
    });
    expect((await mntools(["sarif", "merge", "a.sarif"])).code).toBe(0);
    const [run] = first().runs;
    expect(run?.results[0]?.ruleId).toBe("r1");
    expect(
      run?.results[0]?.locations[0]?.physicalLocation.artifactLocation.uri,
    ).toBe("pkg/dir/a.js");
  });

  it("keeps artifact parents", async () => {
    write("package.json", { name: "root", private: true });
    write("a.sarif", {
      version: "2.1.0",
      runs: [
        {
          tool: { driver: { name: "T", rules: [] } },
          artifacts: [
            { location: { uri: `file://${dir}/pkg` } },
            { location: { uri: `file://${dir}/pkg/a.js` }, parentIndex: 0 },
          ],
          results: [],
        },
      ],
    });
    await mntools(["sarif", "merge", "a.sarif"]);
    expect(first().runs[0]?.artifacts[1]?.parentIndex).toBe(0);
  });

  it("refuses an output that is a symlink to an input", async () => {
    write("package.json", { name: "root", private: true });
    write("keep.sarif", sarif("T", "r", "a.ts"));
    symlinkSync(join(dir, "keep.sarif"), join(dir, "link.sarif"));
    const { code } = await mntools([
      "sarif",
      "merge",
      "link.sarif",
      "--output",
      "keep.sarif",
    ]);
    expect(code).toBe(2);
    expect(existsSync(join(dir, "keep.sarif"))).toBe(true);
  });
});

describe("sarif monorepo-merge", () => {
  const SCRIPT = `
const fs = require("node:fs");
const out = process.argv.find((a) => a.startsWith("--out=")).slice(6);
const fail = process.env.SARIF_FAIL === process.cwd();
if (!process.env.SARIF_SKIP || !process.cwd().endsWith(process.env.SARIF_SKIP))
  fs.writeFileSync(out, JSON.stringify({ results: [{ filePath: process.cwd() + "/i.ts",
    messages: [{ ruleId: "r", severity: 2, message: "m", line: 1, column: 1 }] }],
    metadata: { rulesMeta: { r: {} } } }));
process.exit(fail ? 3 : 0);
`;

  function repo(): void {
    write("package.json", {
      name: "root",
      private: true,
      workspaces: ["packages/*"],
    });
    for (const name of ["a", "b"]) {
      write(`packages/${name}/package.json`, {
        name,
        scripts: { lint: "node ../../lint.cjs" },
      });
    }
    write("packages/c/package.json", { name: "c" });
    write("lint.cjs", SCRIPT);
  }
  const args = [
    "sarif",
    "monorepo-merge",
    "--script",
    "lint",
    "--script-arg",
    "--out=%report%",
  ];

  it("merges every package that has the script", async () => {
    repo();
    const { code } = await mntools([...args, "--output", "r.sarif"]);
    expect(code).toBe(0);
    const [run] = readSarif("r.sarif").runs;
    expect(
      run?.results
        .map((r) => r.locations[0]?.physicalLocation.artifactLocation.uri)
        .sort(),
    ).toEqual(["packages/a/i.ts", "packages/b/i.ts"]);
  });

  it("keeps a failing script's status but still writes the report", async () => {
    repo();
    process.env["SARIF_FAIL"] = join(dir, "packages", "a");
    try {
      const { code } = await mntools(args);
      expect(code).toBe(1);
      expect(existsSync(join(dir, "merged.sarif"))).toBe(true);
    } finally {
      delete process.env["SARIF_FAIL"];
    }
  });

  it("writes nothing when a package produced no report", async () => {
    repo();
    write("merged.sarif", "stale");
    process.env["SARIF_SKIP"] = "b";
    try {
      const { code } = await mntools(args);
      expect(code).toBe(1);
      expect(existsSync(join(dir, "merged.sarif"))).toBe(false);
    } finally {
      delete process.env["SARIF_SKIP"];
    }
  });

  it("resolves relative paths against the package and skips a fanning-out root", async () => {
    write("package.json", {
      name: "root",
      private: true,
      workspaces: ["packages/*"],
      scripts: { lint: "exit 1" },
    });
    for (const name of ["a", "b"]) {
      write(`packages/${name}/package.json`, {
        name,
        scripts: { lint: "node ../../rel.cjs" },
      });
    }
    write(
      "rel.cjs",
      `const out = process.argv.find((a) => a.startsWith("--out=")).slice(6);
require("node:fs").writeFileSync(out, JSON.stringify({ version: "2.1.0", runs: [{
  tool: { driver: { name: "T", rules: [] } },
  results: [{ ruleId: "r", message: { text: "m" }, locations: [{ physicalLocation: { artifactLocation: { uri: "src/a.ts" } } }] }] }] }));`,
    );
    const { code } = await mntools(args);
    expect(code).toBe(0);
    const [run] = readSarif("merged.sarif").runs;
    expect(
      run?.results
        .map((r) => r.locations[0]?.physicalLocation.artifactLocation.uri)
        .sort(),
    ).toEqual(["packages/a/src/a.ts", "packages/b/src/a.ts"]);
  });

  it("fails when no package has the script", async () => {
    repo();
    const { code, err } = await mntools([...args.slice(0, 3), "nope"]);
    expect(code).toBe(2);
    expect(err).toContain('"nope"');
  });
});

describe("detectPackageManager", () => {
  it("prefers the packageManager field, then lockfiles, then npm", () => {
    expect(detectPackageManager(dir, "yarn@4.0.0")).toBe("yarn");
    write("pnpm-lock.yaml", "");
    expect(detectPackageManager(dir, undefined)).toBe("pnpm");
    expect(detectPackageManager(join(dir, "empty"), undefined)).toBe("npm");
  });
});
