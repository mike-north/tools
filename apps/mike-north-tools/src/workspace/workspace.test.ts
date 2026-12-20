import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { workspace } from "../commands/npm/test-fakes.ts";
import { findWorkspace, githubRepo } from "./workspace.ts";

describe("findWorkspace", () => {
  it("lists public packages and honors negated globs", () => {
    const root = workspace();
    const found = findWorkspace(join(root, "apps/app"));
    expect(found.root).toBe(root);
    expect(found.packages.map((p) => [p.name, p.dir])).toEqual([
      ["app", "apps/app"],
      ["@acme/lib", "libs/lib"],
    ]);
  });

  it("treats a lone package as a one-package workspace", () => {
    const root = mkdtempSync(join(tmpdir(), "npm-claim-single-"));
    writeFileSync(join(root, "package.json"), '{"name":"solo"}');
    expect(findWorkspace(root).packages.map((p) => p.name)).toEqual(["solo"]);
  });
});

describe("githubRepo", () => {
  it.each([
    ["github:acme/tools", "acme/tools"],
    ["acme/tools", "acme/tools"],
    ["git+https://github.com/acme/tools.git", "acme/tools"],
    ["git@github.com:acme/tools.git", "acme/tools"],
    ["https://gitlab.com/acme/tools", undefined],
  ])("%s → %s", (url, repo) => {
    expect(githubRepo({ url })).toBe(repo);
  });
});
