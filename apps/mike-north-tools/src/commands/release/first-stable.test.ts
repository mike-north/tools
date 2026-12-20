import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  firstStable,
  firstStableHolds,
  renderFirstStable,
  renderFirstStableGithub,
} from "./first-stable.ts";

let root: string;

function git(...args: string[]): void {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0)
    throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
}

function writePackage(dir: string, name: string, version: string): void {
  mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(
    join(root, dir, "package.json"),
    JSON.stringify({ name, version }),
  );
}

function commit(message: string): void {
  git("add", "-A");
  git(
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@example.com",
    "commit",
    "-qm",
    message,
  );
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "first-stable-"));
  git("init", "-q", "-b", "main");
  writeFileSync(join(root, "pnpm-workspace.yaml"), "packages:\n  - libs/*\n");
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ name: "root", private: true }),
  );
  writePackage("libs/a", "@x/a", "0.4.0");
  writePackage("libs/b", "@x/b", "2.1.0");
  commit("base");
  git("checkout", "-q", "-b", "change");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("firstStable", () => {
  it("passes when nothing changes, and when a 0.x package stays on 0.x", () => {
    expect(firstStableHolds(firstStable({ allow: [] }, root))).toBe(true);
    writePackage("libs/a", "@x/a", "0.5.0");
    commit("bump");
    const report = firstStable({ allow: [] }, root);
    expect(report.packages).toEqual([]);
    expect(renderFirstStable(report)).toContain(
      "No package goes from 0.x to 1.0",
    );
  });

  it("fails when a package goes from 0.x to 1.0", () => {
    writePackage("libs/a", "@x/a", "1.0.0");
    commit("promote");
    const report = firstStable({ allow: [] }, root);
    expect(report.packages).toMatchObject([
      { name: "@x/a", from: "0.4.0", to: "1.0.0", status: "promoted" },
    ]);
    expect(firstStableHolds(report)).toBe(false);
    expect(renderFirstStable(report)).toContain("--allow @x/a");
  });

  it("ignores packages that were already stable", () => {
    writePackage("libs/b", "@x/b", "3.0.0");
    commit("major on a stable package");
    expect(firstStable({ allow: [] }, root).packages).toEqual([]);
  });

  it("lets an allowed package go stable and says so", () => {
    writePackage("libs/a", "@x/a", "1.0.0");
    commit("promote");
    const report = firstStable({ allow: ["@x/a"] }, root);
    expect(report.packages[0]?.status).toBe("allowed");
    expect(firstStableHolds(report)).toBe(true);
  });

  it("fails for a new package that starts at 1.0 but not at 0.0.0", () => {
    writePackage("libs/c", "@x/c", "0.0.0");
    commit("new unstable");
    expect(firstStable({ allow: [] }, root).packages).toEqual([]);
    writePackage("libs/d", "@x/d", "1.0.0");
    commit("new stable");
    expect(firstStable({ allow: [] }, root).packages).toMatchObject([
      { name: "@x/d", from: null, status: "new-stable" },
    ]);
  });

  it("fails on a major changeset for a 0.x package before it is versioned", () => {
    mkdirSync(join(root, ".changeset"));
    writeFileSync(
      join(root, ".changeset", "big.md"),
      '---\n"@x/a": major\n"@x/b": major\n---\n\nBreaking.\n',
    );
    commit("changeset");
    const report = firstStable({ allow: [] }, root);
    expect(report.packages).toMatchObject([
      { name: "@x/a", status: "pending-major", changesets: ["big.md"] },
    ]);
    expect(renderFirstStable(report)).toContain("big.md asks for a major bump");
  });

  it("compares against an explicit commit, as a push to the default branch does", () => {
    writePackage("libs/a", "@x/a", "1.0.0");
    commit("promote");
    git("checkout", "-q", "main");
    git("merge", "-q", "--ff-only", "change");
    expect(firstStable({ allow: [] }, root).packages).toEqual([]);
    const report = firstStable({ allow: [], base: "HEAD~1" }, root);
    expect(report.packages[0]?.status).toBe("promoted");
  });

  it("does not flag a stable package that moved to another directory", () => {
    git("mv", "libs/b", "libs/renamed-b");
    commit("move");
    const report = firstStable({ allow: [] }, root);
    expect(report.packages).toEqual([]);
    expect(firstStableHolds(report)).toBe(true);
  });

  it("says there is nothing to compare when the base is this commit", () => {
    git("checkout", "-q", "main");
    const report = firstStable({ allow: [] }, root);
    expect(report.nothingToCompare).toBe(true);
    expect(renderFirstStable(report)).toContain("Nothing to compare");
  });

  it("reads a changeset that starts with a byte order mark", () => {
    mkdirSync(join(root, ".changeset"));
    writeFileSync(
      join(root, ".changeset", "bom.md"),
      '\uFEFF---\n"@x/a": major\n---\n\nbreaking\n',
    );
    commit("changeset");
    const report = firstStable({ allow: [] }, root);
    expect(firstStableHolds(report)).toBe(false);
  });

  it("explains a missing base", () => {
    expect(() => firstStable({ allow: [], base: "nope" }, root)).toThrow(
      "fetch-depth: 0",
    );
  });

  it("renders GitHub annotations", () => {
    writePackage("libs/a", "@x/a", "1.0.0");
    commit("promote");
    expect(renderFirstStableGithub(firstStable({ allow: [] }, root))).toContain(
      "::error file=libs/a/package.json::@x/a goes from 0.4.0 to 1.0.0",
    );
  });
});
