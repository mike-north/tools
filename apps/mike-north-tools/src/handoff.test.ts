import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  findLocalCopy,
  HANDOFF_ENV,
  NO_LOCAL_ENV,
  runLocalCopy,
} from "./handoff.ts";

const NAME = "mike-north-tools";
let project: string;
let pkgDir: string;
let selfDir: string;

function writeLocalCopy(script: string): void {
  mkdirSync(join(pkgDir, "dist"), { recursive: true });
  writeFileSync(
    join(pkgDir, "package.json"),
    JSON.stringify({
      name: NAME,
      version: "9.9.9",
      bin: { [NAME]: "./dist/bin.mjs" },
    }),
  );
  writeFileSync(join(pkgDir, "dist", "bin.mjs"), script);
}

function find(env: Record<string, string | undefined> = {}, cwd = project) {
  return findLocalCopy({ packageName: NAME, binName: NAME, cwd, selfDir, env });
}

beforeEach(() => {
  const root = mkdtempSync(join(tmpdir(), "mnt-handoff-"));
  project = join(root, "project");
  pkgDir = join(project, "node_modules", NAME);
  selfDir = join(root, "global");
  mkdirSync(pkgDir, { recursive: true });
  mkdirSync(selfDir);
});

describe("findLocalCopy", () => {
  it("finds a copy that resolves from cwd, including from a subdirectory", () => {
    writeLocalCopy("");
    expect(find()).toMatchObject({ version: "9.9.9" });
    const sub = join(project, "a", "b");
    mkdirSync(sub, { recursive: true });
    expect(find({}, sub)?.bin).toMatch(/dist[/\\]bin\.mjs$/);
  });

  it("returns undefined when nothing resolves", () => {
    expect(find({}, selfDir)).toBeUndefined();
  });

  it("does not hand off to itself", () => {
    writeLocalCopy("");
    selfDir = pkgDir;
    expect(find()).toBeUndefined();
  });

  it("does not hand off again from a handoff (loop guard)", () => {
    writeLocalCopy("");
    expect(find({ [HANDOFF_ENV]: selfDir })).toBeUndefined();
  });

  it("can be turned off", () => {
    writeLocalCopy("");
    expect(find({ [NO_LOCAL_ENV]: "1" })).toBeUndefined();
  });

  it("skips a copy whose bin is not built", () => {
    writeLocalCopy("");
    writeFileSync(
      join(pkgDir, "package.json"),
      JSON.stringify({ name: NAME, bin: "./missing.mjs" }),
    );
    expect(find()).toBeUndefined();
  });
});

describe("runLocalCopy", () => {
  it("passes args, marks the handoff, and returns the exit code", async () => {
    const out = join(project, "out.json");
    writeLocalCopy(
      `import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(out)}, JSON.stringify({ argv: process.argv.slice(2), from: process.env.${HANDOFF_ENV} }));
process.exit(3);`,
    );
    const copy = find();
    if (copy === undefined) throw new Error("expected a local copy");
    expect(
      await runLocalCopy(copy, ["doctor", "--format", "json"], selfDir, {}),
    ).toBe(3);
    expect(JSON.parse(readFileSync(out, "utf8"))).toEqual({
      argv: ["doctor", "--format", "json"],
      from: selfDir,
    });
  });
});
