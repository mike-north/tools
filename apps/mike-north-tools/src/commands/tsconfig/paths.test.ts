import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findWorkspace } from "../../workspace/workspace.ts";
import { ensureTsconfigPaths, pathsHold } from "./paths.ts";
import { rollupPath } from "./rollup.ts";

function write(root: string, file: string, content: string | object): void {
  mkdirSync(join(root, file, ".."), { recursive: true });
  writeFileSync(
    join(root, file),
    typeof content === "string" ? content : JSON.stringify(content),
  );
}

const ROLLUP_CONFIG = `{
  // comments are allowed
  "extends": "../../api-extractor.base.json",
  "dtsRollup": { "alphaTrimmedFilePath": "<projectFolder>/dist/<unscopedPackageName>-alpha.d.ts" },
}`;

function repo(): string {
  const root = mkdtempSync(join(tmpdir(), "tsconfig-paths-test-"));
  write(root, "pnpm-workspace.yaml", "packages:\n  - libs/*\n  - apps/*\n");
  write(root, "package.json", { name: "root", private: true });
  write(root, "api-extractor.base.json", {
    dtsRollup: {
      enabled: true,
      publicTrimmedFilePath: "<projectFolder>/dist/public.d.ts",
    },
  });
  write(root, "libs/core/package.json", { name: "@acme/core" });
  write(root, "libs/core/api-extractor.json", ROLLUP_CONFIG);
  write(root, "libs/util/package.json", {
    name: "@acme/util",
    dependencies: { "@acme/core": "workspace:*" },
  });
  write(root, "libs/util/api-extractor.json", ROLLUP_CONFIG);
  write(root, "libs/util/tsconfig.json", "{}");
  write(root, "apps/app/package.json", {
    name: "@acme/app",
    dependencies: { "@acme/util": "workspace:*" },
    devDependencies: { "@acme/core": "workspace:*" },
  });
  write(
    root,
    "apps/app/tsconfig.json",
    `{
  // keep me
  "compilerOptions": {
    "strict": true,
    "paths": {
      "@acme/app": ["./src/index.ts"],
      "@acme/stale": ["./nope.d.ts"],
      "#local/*": ["./src/*"]
    }
  }
}
`,
  );
  return root;
}

const options = {
  tsconfig: "tsconfig.json",
  rollup: "alpha" as const,
  apiExtractorConfig: undefined,
  dryRun: false,
  prune: false,
  skipWithoutRollup: false,
};

describe("tsconfig ensure-paths", () => {
  it("maps each declared dependency to its alpha rollup, from the API Extractor config", () => {
    const root = repo();
    const report = ensureTsconfigPaths(findWorkspace(root), options);
    const app = report.packages.find((p) => p.name === "@acme/app");
    // @acme/util has no alpha rollup enabled: dtsRollup.enabled comes from the base,
    // but only the public path is set there; the alpha path comes from the child.
    expect(app?.entries.map((e) => [e.dependency, e.status])).toEqual([
      ["@acme/util", "added"],
      ["@acme/core", "added"],
      ["@acme/app", "undeclared"],
    ]);
    expect(pathsHold(report)).toBe(false);
    const text = readFileSync(join(root, "apps/app/tsconfig.json"), "utf8");
    expect(text).toContain("// keep me");
    const json = JSON.parse(text.replace(/\/\/.*$/gm, "")) as {
      compilerOptions: { paths: Record<string, string[]> };
    };
    expect(json.compilerOptions.paths).toMatchObject({
      "@acme/util": ["../../libs/util/dist/util-alpha.d.ts"],
      "@acme/core": ["../../libs/core/dist/core-alpha.d.ts"],
      "@acme/app": ["./src/index.ts"],
      "#local/*": ["./src/*"],
    });
    const util = report.packages.find((p) => p.name === "@acme/util");
    expect(util?.entries[0]).toMatchObject({
      dependency: "@acme/core",
      detail: "../core/dist/core-alpha.d.ts",
    });
    const core = report.packages.find((p) => p.name === "@acme/core");
    expect(core?.hasTsconfig).toBe(false);
  });

  it("is idempotent and creates paths in a tsconfig that has none", () => {
    const root = repo();
    ensureTsconfigPaths(findWorkspace(root), options);
    const again = ensureTsconfigPaths(findWorkspace(root), options);
    const statuses = again.packages.flatMap((p) =>
      p.entries.map((e) => e.status),
    );
    expect(statuses.filter((s) => s !== "unchanged")).toEqual(["undeclared"]);
    expect(
      JSON.parse(readFileSync(join(root, "libs/util/tsconfig.json"), "utf8")),
    ).toEqual({
      compilerOptions: {
        paths: { "@acme/core": ["../core/dist/core-alpha.d.ts"] },
      },
    });
  });

  it("writes nothing with --dry-run, and prunes only with --prune", () => {
    const root = repo();
    const before = readFileSync(join(root, "apps/app/tsconfig.json"), "utf8");
    const dry = ensureTsconfigPaths(findWorkspace(root), {
      ...options,
      dryRun: true,
      prune: true,
    });
    expect(readFileSync(join(root, "apps/app/tsconfig.json"), "utf8")).toBe(
      before,
    );
    expect(pathsHold(dry)).toBe(false);
    const pruned = ensureTsconfigPaths(findWorkspace(root), {
      ...options,
      prune: true,
    });
    expect(pathsHold(pruned)).toBe(true);
    const paths = (
      JSON.parse(
        readFileSync(join(root, "apps/app/tsconfig.json"), "utf8").replace(
          /\/\/.*$/gm,
          "",
        ),
      ) as { compilerOptions: { paths: Record<string, unknown> } }
    ).compilerOptions.paths;
    expect(Object.keys(paths).sort()).toEqual([
      "#local/*",
      "@acme/core",
      "@acme/stale",
      "@acme/util",
    ]);
  });

  it("reports a dependency with no rollup as an error and never guesses", () => {
    const root = repo();
    write(root, "libs/core/api-extractor.json", "{}");
    const report = ensureTsconfigPaths(findWorkspace(root), options);
    const entry = report.packages
      .find((p) => p.name === "@acme/util")
      ?.entries.find((e) => e.dependency === "@acme/core");
    expect(entry?.status).toBe("error");
    expect(entry?.detail).toMatch(/does not write the alpha rollup/);
  });

  it("supports other rollups", () => {
    const root = repo();
    const core = findWorkspace(root).allPackages.find(
      (p) => p.name === "@acme/core",
    );
    expect(core).toBeDefined();
    if (core === undefined) return;
    const found = rollupPath(root, core, "public", undefined);
    expect(found).toMatchObject({
      found: true,
      file: join(root, "libs/core/dist/public.d.ts"),
    });
  });

  it("writes paths relative to baseUrl, and leaves an invalid tsconfig alone", () => {
    const root = repo();
    write(
      root,
      "libs/util/tsconfig.json",
      '{ "compilerOptions": { "baseUrl": "src" } }',
    );
    write(
      root,
      "apps/app/tsconfig.json",
      '{"compilerOptions": {"a": 1 "b": 2}}',
    );
    const report = ensureTsconfigPaths(findWorkspace(root), options);
    expect(
      JSON.parse(readFileSync(join(root, "libs/util/tsconfig.json"), "utf8")),
    ).toMatchObject({
      compilerOptions: {
        paths: { "@acme/core": ["../../core/dist/core-alpha.d.ts"] },
      },
    });
    expect(readFileSync(join(root, "apps/app/tsconfig.json"), "utf8")).toBe(
      '{"compilerOptions": {"a": 1 "b": 2}}',
    );
    expect(
      report.packages.find((p) => p.name === "@acme/app")?.entries[0],
    ).toMatchObject({ status: "error" });
  });

  it("turns an unreadable API Extractor config into an error, or skips it", () => {
    const root = repo();
    write(
      root,
      "libs/core/api-extractor.json",
      '{ "extends": "./missing.json" }',
    );
    const failing = ensureTsconfigPaths(findWorkspace(root), options);
    expect(
      failing.packages
        .find((p) => p.name === "@acme/util")
        ?.entries.map((e) => e.status),
    ).toEqual(["error"]);
    const skipped = ensureTsconfigPaths(findWorkspace(root), {
      ...options,
      skipWithoutRollup: true,
    });
    expect(
      skipped.packages
        .find((p) => p.name === "@acme/util")
        ?.entries.map((e) => e.status),
    ).toEqual(["skipped"]);
  });

  it("indents with tabs when the file does", () => {
    const root = repo();
    write(
      root,
      "libs/util/tsconfig.json",
      '{\n\t"compilerOptions": {\n\t\t"strict": true\n\t}\n}\n',
    );
    ensureTsconfigPaths(findWorkspace(root), options);
    expect(
      readFileSync(join(root, "libs/util/tsconfig.json"), "utf8"),
    ).toContain('\t\t"paths"');
  });
});
