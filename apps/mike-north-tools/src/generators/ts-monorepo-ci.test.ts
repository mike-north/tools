import { createHash } from "node:crypto";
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

  it("leaves an edited file alone unless forced, and keeps updating the rest", () => {
    const tree = createTreeWithEmptyWorkspace();
    tsMonorepoCi(tree, {});
    const path = `${DEFAULT_DIRECTORY}/install.sh`;
    tree.write(path, "# mine\n");
    tsMonorepoCi(tree, {});
    expect(tree.read(path, "utf8")).toBe("# mine\n");
    tsMonorepoCi(tree, { force: true });
    expect(tree.read(path, "utf8")).toBe(
      readFileSync(join(FILES, "install.sh"), "utf8"),
    );
  });

  it("removes a file an earlier run wrote that is no longer a template", () => {
    const tree = createTreeWithEmptyWorkspace();
    tsMonorepoCi(tree, {});
    const recordPath = `${DEFAULT_DIRECTORY}/${RECORD_FILE}`;
    const record = JSON.parse(tree.read(recordPath, "utf8") ?? "") as {
      files: Record<string, string>;
    };
    const old = "echo old\n";
    tree.write(`${DEFAULT_DIRECTORY}/old.sh`, old);
    record.files["old.sh"] = createHash("sha256").update(old).digest("hex");
    tree.write(recordPath, JSON.stringify(record));
    tsMonorepoCi(tree, {});
    expect(tree.exists(`${DEFAULT_DIRECTORY}/old.sh`)).toBe(false);
  });

  it("rejects a directory that is empty, absolute or escapes the workspace", () => {
    const tree = createTreeWithEmptyWorkspace();
    for (const directory of ["", ".", "./", "/x", "../x", "a/../../x"]) {
      expect(() => {
        tsMonorepoCi(tree, { directory });
      }).toThrow(/directory/);
    }
  });
});
