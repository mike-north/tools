import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findWorkspace } from "../../workspace/workspace.ts";
import { checkLayers, layersHold, renderLayersCheck } from "./check.ts";
import { readLayers } from "./config.ts";
import { ensureSyncpack } from "./syncpack.ts";

type Manifest = Record<string, unknown>;

function repo(packages: Record<string, Manifest>, layersYaml: string): string {
  const root = mkdtempSync(join(tmpdir(), "layers-test-"));
  writeFileSync(join(root, "pnpm-workspace.yaml"), "packages:\n  - libs/*\n");
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ name: "root", private: true }),
  );
  for (const [dir, manifest] of Object.entries(packages)) {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, "package.json"), JSON.stringify(manifest));
  }
  writeFileSync(join(root, ".package-layers.yml"), layersYaml);
  return root;
}

const LAYERS = `layers:
  - name: foundation
    packages: ["@acme/util-*"]
  - name: domain
    packages: ["@acme/model"]
  - name: app
    packages: ["@acme/app"]
`;

const PACKAGES: Record<string, Manifest> = {
  "libs/util-a": { name: "@acme/util-a" },
  "libs/util-b": { name: "@acme/util-b" },
  "libs/model": {
    name: "@acme/model",
    dependencies: { "@acme/util-a": "workspace:*", zod: "^4.0.0" },
  },
  "libs/app": {
    name: "@acme/app",
    private: true,
    dependencies: { "@acme/model": "workspace:*" },
    devDependencies: { "@acme/util-b": "workspace:*" },
  },
};

function check(root: string, allowUnlayered = false) {
  return checkLayers(
    findWorkspace(root),
    readLayers(root, ".package-layers.yml"),
    {
      file: ".package-layers.yml",
      allowUnlayered,
    },
  );
}

describe("layers check", () => {
  it("passes when every dependency points to a lower layer, skipping layers", () => {
    const report = check(repo(PACKAGES, LAYERS));
    expect(report.violations).toEqual([]);
    expect(report.unlayered).toEqual([]);
    expect(layersHold(report)).toBe(true);
  });

  it("reports a dependency on a higher layer, private packages included", () => {
    const root = repo(
      {
        ...PACKAGES,
        "libs/util-a": {
          name: "@acme/util-a",
          peerDependencies: { "@acme/app": "workspace:*" },
        },
      },
      LAYERS,
    );
    const report = check(root);
    expect(report.violations).toEqual([
      {
        kind: "higher-layer",
        from: "@acme/util-a",
        fromLayer: "foundation",
        to: "@acme/app",
        toLayer: "app",
        field: "peerDependencies",
      },
    ]);
    expect(layersHold(report)).toBe(false);
  });

  it("reports a same-layer dependency and says it means a new layer", () => {
    const report = check(
      repo(
        {
          ...PACKAGES,
          "libs/util-b": {
            name: "@acme/util-b",
            dependencies: { "@acme/util-a": "workspace:*" },
          },
        },
        LAYERS,
      ),
    );
    expect(report.violations).toHaveLength(1);
    expect(report.violations[0]).toMatchObject({
      kind: "same-layer",
      from: "@acme/util-b",
      to: "@acme/util-a",
    });
    expect(renderLayersCheck(report)).toContain("you have found a new layer");
  });

  it("fails on packages in no layer unless allowed", () => {
    const root = repo(
      { ...PACKAGES, "libs/extra": { name: "@acme/extra" } },
      LAYERS,
    );
    expect(layersHold(check(root))).toBe(false);
    expect(check(root).unlayered).toEqual(["@acme/extra"]);
    const allowed = check(root, true);
    expect(allowed.violations).toHaveLength(0);
    expect(layersHold(allowed)).toBe(true);
    expect(renderLayersCheck(allowed)).toContain(
      "· @acme/extra is in no layer",
    );
  });

  it("rejects a package in two layers and a missing file", () => {
    const root = repo(
      PACKAGES,
      `layers:\n  - name: a\n    packages: ["@acme/*"]\n  - name: b\n    packages: ["@acme/app"]\n`,
    );
    expect(() => check(root)).toThrow(/more than one layer/);
    expect(() => readLayers(root, "nope.yml")).toThrow(/does not exist/);
  });

  it("warns about globs that match nothing", () => {
    const root = repo(
      PACKAGES,
      `layers:\n  - name: a\n    packages: ["@acme/util-*", "@acme/model", "@acme/app", "@acme/ghost"]\n`,
    );
    expect(check(root).unmatchedGlobs).toEqual(["a: @acme/ghost"]);
  });
});

describe("layers ensure-syncpack", () => {
  const run = (root: string, dryRun = false) =>
    ensureSyncpack(
      findWorkspace(root),
      readLayers(root, ".package-layers.yml"),
      { cwd: root, syncpackConfig: undefined, dryRun },
    );

  it("creates the config with one banned group per layer", () => {
    const root = repo(PACKAGES, LAYERS);
    expect(run(root, true).status).toBe("would-create");
    expect(run(root).status).toBe("created");
    const config = JSON.parse(
      readFileSync(join(root, ".syncpackrc.json"), "utf8"),
    ) as { versionGroups: Record<string, unknown>[] };
    expect(config.versionGroups).toEqual([
      expect.objectContaining({
        packages: ["@acme/util-a", "@acme/util-b"],
        dependencies: [
          "@acme/util-a",
          "@acme/util-b",
          "@acme/model",
          "@acme/app",
        ],
        isBanned: true,
      }),
      expect.objectContaining({
        packages: ["@acme/model"],
        dependencies: ["@acme/model", "@acme/app"],
      }),
      expect.objectContaining({
        packages: ["@acme/app"],
        dependencies: ["@acme/app"],
      }),
    ]);
  });

  it("is idempotent, keeps other groups and replaces its own", () => {
    const root = repo(PACKAGES, LAYERS);
    const other = { dependencies: ["$LOCAL"], pinVersion: "workspace:*" };
    writeFileSync(
      join(root, ".syncpackrc.json"),
      JSON.stringify({ $schema: "x", versionGroups: [other] }),
    );
    expect(run(root).status).toBe("updated");
    expect(run(root).status).toBe("unchanged");
    expect(run(root, true).status).toBe("unchanged");
    writeFileSync(
      join(root, ".package-layers.yml"),
      `layers:\n  - name: low\n    packages: ["@acme/util-*"]\n  - name: high\n    packages: ["@acme/model", "@acme/app"]\n`,
    );
    expect(run(root).status).toBe("updated");
    const config = JSON.parse(
      readFileSync(join(root, ".syncpackrc.json"), "utf8"),
    ) as { $schema: string; versionGroups: { label?: string }[] };
    expect(config.$schema).toBe("x");
    expect(config.versionGroups).toHaveLength(3);
    expect(config.versionGroups.at(-1)).toEqual(other);
  });

  it("refuses a syncpack config it cannot edit", () => {
    const root = repo(PACKAGES, LAYERS);
    writeFileSync(join(root, ".syncpackrc.js"), "module.exports = {}");
    expect(() => run(root)).toThrow(/not JSON/);
  });
});
