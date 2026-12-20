import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import {
  findWorkspace,
  type Manifest,
  type WorkspacePackage,
} from "../npm/workspace.ts";
import { escapeData, escapeProperty } from "../skill-audit/output.ts";

export interface FirstStableOptions {
  /** Packages that may go stable in this change. */
  readonly allow: readonly string[];
  /** Git ref to compare against. Default: the repository's default branch. */
  readonly base?: string | undefined;
}

/**
 * - `ok`: stays on 0.x, or was already stable. Not listed in the report.
 * - `allowed`: goes stable, and was named with `--allow`.
 * - `promoted`: moves from 0.x to 1.0 or later in this change.
 * - `new-stable`: a new package that starts at 1.0 or later.
 * - `pending-major`: a changeset asks for a major bump on a 0.x package, so
 *   versioning it would produce 1.0.0.
 */
type Status = "ok" | "allowed" | "promoted" | "new-stable" | "pending-major";

interface PackageResult {
  readonly name: string;
  readonly dir: string;
  /** Version at the base; null when the package is new. */
  readonly from: string | null;
  readonly to: string;
  readonly status: Exclude<Status, "ok">;
  /** Changeset files that ask for the major bump. */
  readonly changesets: readonly string[];
}

export interface FirstStableReport {
  readonly root: string;
  /** The ref compared against, and the commit it resolved to. */
  readonly base: { readonly ref: string; readonly commit: string };
  readonly checked: number;
  readonly packages: readonly PackageResult[];
}

const VIOLATIONS: ReadonlySet<Status> = new Set([
  "promoted",
  "new-stable",
  "pending-major",
]);

function git(cwd: string, args: readonly string[]): string | undefined {
  const result = spawnSync("git", [...args], { cwd, encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : undefined;
}

function major(version: string | undefined): number | undefined {
  const match = /^v?(\d+)\./.exec(version?.trim() ?? "");
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

function candidates(cwd: string): string[] {
  const head = git(cwd, [
    "symbolic-ref",
    "--short",
    "refs/remotes/origin/HEAD",
  ]);
  return [
    ...(head === undefined ? [] : [head]),
    "origin/main",
    "main",
    "origin/master",
    "master",
  ];
}

/** Resolves the ref to compare against, then the point this change forked from it. */
function resolveBase(
  cwd: string,
  requested: string | undefined,
): { ref: string; commit: string } {
  const refs = requested === undefined ? candidates(cwd) : [requested];
  for (const ref of refs) {
    const tip = git(cwd, ["rev-parse", "--verify", `${ref}^{commit}`]);
    if (tip === undefined) continue;
    return { ref, commit: git(cwd, ["merge-base", "HEAD", tip]) ?? tip };
  }
  throw new Error(
    requested === undefined
      ? "Cannot find a base branch to compare against. Pass --base <ref>."
      : `Cannot find ${requested} in this repository. In CI, check out with fetch-depth: 0 so the base commit is available.`,
  );
}

function versionAt(
  cwd: string,
  commit: string,
  pkg: WorkspacePackage,
): string | null {
  const text = git(cwd, [
    "show",
    `${commit}:${posix.join(pkg.dir.replaceAll("\\", "/"), "package.json")}`,
  ]);
  if (text === undefined) return null;
  return (JSON.parse(text) as Manifest).version ?? null;
}

const CHANGESET_LINE =
  /^["']?([^"':]+?)["']?\s*:\s*["']?(major|minor|patch)["']?\s*$/;

/** Package name to the changeset files that ask for a major bump. */
function majorChangesets(root: string): Map<string, string[]> {
  const folder = join(root, ".changeset");
  const found = new Map<string, string[]>();
  if (!existsSync(folder)) return found;
  for (const file of readdirSync(folder).sort()) {
    if (!file.endsWith(".md") || file === "README.md") continue;
    const lines = readFileSync(join(folder, file), "utf8").split(/\r?\n/);
    if (lines[0]?.trim() !== "---") continue;
    for (const line of lines.slice(1)) {
      if (line.trim() === "---") break;
      const match = CHANGESET_LINE.exec(line.trim());
      if (match?.[1] === undefined || match[2] !== "major") continue;
      found.set(match[1], [...(found.get(match[1]) ?? []), file]);
    }
  }
  return found;
}

export function firstStable(
  options: FirstStableOptions,
  cwd: string,
): FirstStableReport {
  const workspace = findWorkspace(cwd);
  const base = resolveBase(workspace.root, options.base);
  const pendingMajor = majorChangesets(workspace.root);
  const allowed = new Set(options.allow);
  const results: PackageResult[] = [];

  for (const pkg of workspace.packages) {
    const to = pkg.manifest.version;
    if (to === undefined) continue;
    const from = versionAt(workspace.root, base.commit, pkg);
    const toMajor = major(to);
    const fromMajor = major(from ?? undefined);
    const changesets = pendingMajor.get(pkg.name) ?? [];

    let status: Status = "ok";
    if (toMajor !== undefined && toMajor >= 1) {
      if (from === null) status = "new-stable";
      else if (fromMajor === 0) status = "promoted";
    } else if (toMajor === 0 && changesets.length > 0) {
      status = "pending-major";
    }
    if (status === "ok") continue;
    results.push({
      name: pkg.name,
      dir: pkg.dir,
      from,
      to,
      status: allowed.has(pkg.name) ? "allowed" : status,
      changesets,
    });
  }
  return {
    root: workspace.root,
    base,
    checked: workspace.packages.length,
    packages: results,
  };
}

export function firstStableHolds(report: FirstStableReport): boolean {
  return report.packages.every((p) => !VIOLATIONS.has(p.status));
}

function describe(p: PackageResult): string {
  switch (p.status) {
    case "promoted":
      return `goes from ${p.from ?? "?"} to ${p.to}`;
    case "new-stable":
      return `is new and starts at ${p.to}`;
    case "pending-major":
      return `is ${p.to} and ${p.changesets.join(", ")} asks for a major bump, which makes it 1.0.0`;
    case "allowed":
      return `goes stable (${p.from ?? "new"} to ${p.to}), allowed`;
  }
}

export function renderFirstStable(report: FirstStableReport): string {
  const lines = report.packages.map(
    (p) =>
      `${firstStableHolds({ ...report, packages: [p] }) ? "ok " : "FAIL"} ${p.name} ${describe(p)}`,
  );
  const failed = report.packages.filter((p) => VIOLATIONS.has(p.status));
  const verdict = firstStableHolds(report)
    ? `No package goes from 0.x to 1.0 or later since ${report.base.ref} (${String(report.checked)} checked).`
    : `${String(failed.length)} package${failed.length === 1 ? "" : "s"} would go stable. If that is intended, rerun with ${failed.map((p) => `--allow ${p.name}`).join(" ")}.`;
  return [...lines, verdict].join("\n");
}

export function renderFirstStableGithub(report: FirstStableReport): string {
  const lines = report.packages.map((p) => {
    const level = VIOLATIONS.has(p.status) ? "error" : "notice";
    const file = `${p.dir === "." ? "" : `${p.dir}/`}package.json`;
    return `::${level} file=${escapeProperty(file)}::${escapeData(`${p.name} ${describe(p)}`)}`;
  });
  return [...lines, renderFirstStable(report).split("\n").at(-1) ?? ""].join(
    "\n",
  );
}

export function renderFirstStableError(message: string): string {
  return `::error::${escapeData(message)}`;
}
