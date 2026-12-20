import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { applyEdits, modify, parse } from "jsonc-parser";
import { workspaceGraph } from "../../workspace/graph.ts";
import type { Workspace } from "../../workspace/workspace.ts";
import { rollupPath, type Rollup } from "./rollup.ts";

type EntryStatus =
  | "unchanged"
  | "added"
  | "updated"
  | "removed"
  | "would-add"
  | "would-update"
  | "would-remove"
  /** A path for a workspace package the package does not declare; kept unless --prune. */
  | "undeclared"
  | "error";

interface PathEntry {
  readonly dependency: string;
  readonly status: EntryStatus;
  /** The path as written to tsconfig, or the reason for an error. */
  readonly detail?: string;
}

interface PackagePaths {
  readonly name: string;
  readonly dir: string;
  /** False when the package has no tsconfig to edit. */
  readonly hasTsconfig: boolean;
  readonly entries: readonly PathEntry[];
}

export interface TsconfigPathsReport {
  readonly tsconfig: string;
  readonly rollup: Rollup;
  readonly dryRun: boolean;
  readonly packages: readonly PackagePaths[];
}

function posix(path: string): string {
  return path.split(sep).join("/");
}

function samePaths(current: unknown, wanted: string): boolean {
  return (
    Array.isArray(current) && current.length === 1 && current[0] === wanted
  );
}

/**
 * Makes each package's tsconfig `paths` point every workspace package it
 * declares as a dependency at that package's declaration rollup. Only the
 * declared dependencies get a path, so a package cannot import another it
 * does not depend on, and a package never gets a path for itself.
 *
 * The entries it owns are the ones keyed by a workspace package name. Others
 * are never touched. A path for a workspace package the package does not
 * declare is reported as undeclared, and removed only with `prune`.
 */
export function ensureTsconfigPaths(
  workspace: Workspace,
  options: {
    tsconfig: string;
    rollup: Rollup;
    apiExtractorConfig: string | undefined;
    dryRun: boolean;
    prune: boolean;
  },
): TsconfigPathsReport {
  const graph = workspaceGraph(workspace);
  const workspaceNames = new Set(graph.packages.map((p) => p.name));
  const packages: PackagePaths[] = [];

  for (const pkg of graph.packages) {
    const file = join(workspace.root, pkg.dir, options.tsconfig);
    const base = { name: pkg.name, dir: pkg.dir };
    if (!existsSync(file)) {
      packages.push({ ...base, hasTsconfig: false, entries: [] });
      continue;
    }
    let text = readFileSync(file, "utf8");
    const parsed = parse(text, [], { allowTrailingComma: true }) as
      { compilerOptions?: { paths?: unknown } } | undefined;
    const compilerOptions = parsed?.compilerOptions;
    const current: Record<string, unknown> =
      typeof compilerOptions?.paths === "object" &&
      compilerOptions.paths !== null
        ? (compilerOptions.paths as Record<string, unknown>)
        : {};

    const declared = [
      ...new Map(
        graph.edges.filter((e) => e.from === pkg).map((e) => [e.to.name, e.to]),
      ).values(),
    ];
    const entries: PathEntry[] = [];
    const edit = (key: string, value: unknown): void => {
      text = applyEdits(
        text,
        modify(text, ["compilerOptions", "paths", key], value, {
          formattingOptions: { insertSpaces: true, tabSize: 2 },
        }),
      );
    };

    for (const dep of declared) {
      const lookup = rollupPath(
        workspace.root,
        dep,
        options.rollup,
        options.apiExtractorConfig,
      );
      if (!lookup.found) {
        entries.push({
          dependency: dep.name,
          status: "error",
          detail: lookup.reason,
        });
        continue;
      }
      const rel = posix(relative(dirname(file), lookup.file));
      const wanted = rel.startsWith(".") ? rel : `./${rel}`;
      if (samePaths(current[dep.name], wanted)) {
        entries.push({
          dependency: dep.name,
          status: "unchanged",
          detail: wanted,
        });
        continue;
      }
      const exists = dep.name in current;
      if (!options.dryRun) edit(dep.name, [wanted]);
      entries.push({
        dependency: dep.name,
        status: options.dryRun
          ? exists
            ? "would-update"
            : "would-add"
          : exists
            ? "updated"
            : "added",
        detail: wanted,
      });
    }

    const declaredNames = new Set(declared.map((d) => d.name));
    for (const key of Object.keys(current)) {
      if (!workspaceNames.has(key) || declaredNames.has(key)) continue;
      if (!options.prune) {
        entries.push({
          dependency: key,
          status: "undeclared",
          detail:
            key === pkg.name
              ? "a package must not have a path for itself"
              : `${pkg.name} does not declare ${key} as a dependency`,
        });
        continue;
      }
      if (!options.dryRun) edit(key, undefined);
      entries.push({
        dependency: key,
        status: options.dryRun ? "would-remove" : "removed",
      });
    }

    if (!options.dryRun && text !== readFileSync(file, "utf8")) {
      writeFileSync(file, text);
    }
    packages.push({ ...base, hasTsconfig: true, entries });
  }
  return {
    tsconfig: options.tsconfig,
    rollup: options.rollup,
    dryRun: options.dryRun,
    packages,
  };
}

const FAILED: ReadonlySet<EntryStatus> = new Set([
  "undeclared",
  "error",
  "would-add",
  "would-update",
  "would-remove",
]);

export function pathsHold(report: TsconfigPathsReport): boolean {
  return report.packages.every((p) =>
    p.entries.every((e) => !FAILED.has(e.status)),
  );
}

export function renderTsconfigPaths(report: TsconfigPathsReport): string {
  const lines: string[] = [];
  let entries = 0;
  for (const pkg of report.packages) {
    if (!pkg.hasTsconfig) {
      lines.push(`· ${pkg.name}: no ${report.tsconfig}, skipped.`);
      continue;
    }
    for (const e of pkg.entries) {
      entries++;
      const mark = FAILED.has(e.status)
        ? "✘"
        : e.status === "unchanged"
          ? "·"
          : "✔";
      lines.push(
        `${mark} ${pkg.name} → ${e.dependency}: ${e.status}${e.detail === undefined ? "" : ` (${e.detail})`}`,
      );
    }
  }
  lines.push(
    pathsHold(report)
      ? `${String(entries)} paths to the ${report.rollup} rollup${report.dryRun ? " already hold" : " hold"}.`
      : "Some paths do not hold; see ✘ above.",
  );
  return lines.join("\n");
}
