import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createTreeWithEmptyWorkspace } from "@nx/devkit/testing";
import { describe, expect, it } from "vitest";
import tsMonorepoCi, {
  DEFAULT_DIRECTORY,
  RECORD_FILE,
} from "./ts-monorepo-ci.ts";

const FILES = join(import.meta.dirname, "ts-monorepo-ci", "files");
const TEMPLATE_NAMES = readdirSync(FILES).sort();

describe("ts-monorepo-ci generator", () => {
  it("writes every template file and a record into the default directory", () => {
    const tree = createTreeWithEmptyWorkspace();
    tsMonorepoCi(tree, {});
    for (const name of TEMPLATE_NAMES) {
      expect(tree.read(`${DEFAULT_DIRECTORY}/${name}`, "utf8")).toBe(
        readFileSync(join(FILES, name), "utf8"),
      );
    }
    const record = JSON.parse(
      tree.read(`${DEFAULT_DIRECTORY}/${RECORD_FILE}`, "utf8") ?? "",
    ) as { generator: string; version: string; options: unknown };
    expect(record.generator).toBe("mike-north-tools:ts-monorepo-ci");
    expect(record.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(record.options).toEqual({ directory: DEFAULT_DIRECTORY });
  });

  it("writes to another directory, leaving the default one alone", () => {
    const tree = createTreeWithEmptyWorkspace();
    tsMonorepoCi(tree, { directory: ".github/actions/setup" });
    expect(tree.exists(".github/actions/setup/action.yml")).toBe(true);
    expect(tree.exists(`${DEFAULT_DIRECTORY}/action.yml`)).toBe(false);
  });

  it("is idempotent: a second run leaves every file as it was", () => {
    const tree = createTreeWithEmptyWorkspace();
    tsMonorepoCi(tree, {});
    const first = tree
      .listChanges()
      .map((c) => [c.path, c.content?.toString()] as const);
    tsMonorepoCi(tree, {});
    const second = tree
      .listChanges()
      .map((c) => [c.path, c.content?.toString()] as const);
    expect(second).toEqual(first);
  });

  it("pins every third-party action by commit SHA", () => {
    const tree = createTreeWithEmptyWorkspace();
    tsMonorepoCi(tree, {});
    const action = tree.read(`${DEFAULT_DIRECTORY}/action.yml`, "utf8") ?? "";
    const uses = [...action.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
    expect(uses.length).toBeGreaterThan(0);
    for (const ref of uses) expect(ref).toMatch(/@[0-9a-f]{40}$/);
  });
});
