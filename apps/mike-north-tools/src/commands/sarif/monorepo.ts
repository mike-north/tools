import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { findWorkspace } from "../npm/workspace.ts";
import { mergeReports, type MergeReport } from "./merge.ts";

export const PACKAGE_MANAGERS = ["pnpm", "npm", "yarn", "bun"] as const;
export type PackageManager = (typeof PACKAGE_MANAGERS)[number];

export interface MonorepoMergeOptions {
  readonly script: string;
  /** Arguments for the script; `%report%` becomes the package's report path. */
  readonly scriptArgs: readonly string[];
  readonly output: string;
  readonly packageManager: PackageManager | undefined;
}

export interface MonorepoMergeReport {
  readonly root: string;
  readonly script: string;
  readonly packageManager: PackageManager;
  readonly packages: readonly {
    readonly name: string;
    readonly dir: string;
    /** Exit status of the script; null if it could not be started. */
    readonly status: number | null;
    readonly reported: boolean;
  }[];
  /** First non-zero script status, else 0. */
  readonly scriptStatus: number;
  /** Null when a report was missing and nothing was written. */
  readonly merged: MergeReport | null;
}

/** The package manager named by package.json or implied by a lockfile. */
export function detectPackageManager(
  root: string,
  field: string | undefined,
): PackageManager {
  const named = field?.split("@")[0];
  const fromField = PACKAGE_MANAGERS.find((pm) => pm === named);
  if (fromField !== undefined) return fromField;
  const locks: [string, PackageManager][] = [
    ["pnpm-lock.yaml", "pnpm"],
    ["yarn.lock", "yarn"],
    ["bun.lock", "bun"],
    ["bun.lockb", "bun"],
    ["package-lock.json", "npm"],
  ];
  return locks.find(([file]) => existsSync(join(root, file)))?.[1] ?? "npm";
}

function runArgs(pm: PackageManager, script: string, args: string[]): string[] {
  // npm needs `--` to pass options through to the script.
  return pm === "npm"
    ? ["run", script, "--", ...args]
    : ["run", script, ...args];
}

export function monorepoMerge(
  options: MonorepoMergeOptions,
  cwd: string,
  log: (line: string) => void,
): MonorepoMergeReport {
  const workspace = findWorkspace(cwd, { includePrivate: true });
  const { root } = workspace;
  const packageManager =
    options.packageManager ??
    detectPackageManager(
      root,
      (workspace.rootManifest as { packageManager?: string }).packageManager,
    );
  const members = workspace.packages.filter((p) => p.dir !== ".");
  const targets = (members.length > 0 ? members : workspace.packages).filter(
    (p) =>
      typeof (p.manifest as { scripts?: Record<string, string> }).scripts?.[
        options.script
      ] === "string",
  );
  if (targets.length === 0)
    throw new Error(
      `No workspace package in ${root} has a "${options.script}" script.`,
    );
  const output = resolve(cwd, options.output);
  // A previous analysis must not survive a run that fails to produce a new one.
  rmSync(output, { force: true });

  const tmp = mkdtempSync(join(tmpdir(), "sarif-monorepo-"));
  try {
    const packages = targets.map((pkg, i) => {
      const report = join(tmp, `${String(i)}.json`);
      log(`── ${pkg.name}: ${packageManager} run ${options.script}`);
      const result = spawnSync(
        packageManager,
        runArgs(
          packageManager,
          options.script,
          options.scriptArgs.map((a) => a.replaceAll("%report%", report)),
        ),
        // The script's own output goes to stderr; stdout stays the result.
        {
          cwd: join(root, pkg.dir),
          stdio: ["ignore", 2, 2],
          // Windows package managers are .cmd shims.
          shell: process.platform === "win32",
        },
      );
      if (result.error !== undefined)
        throw new Error(
          `Could not run ${packageManager} in ${pkg.dir}: ${result.error.message}`,
          { cause: result.error },
        );
      return {
        name: pkg.name,
        dir: pkg.dir,
        status: result.error === undefined ? result.status : null,
        report,
        reported: existsSync(report),
      };
    });
    const failing = packages.find((p) => p.status !== 0);
    const scriptStatus = failing === undefined ? 0 : (failing.status ?? 1);
    const complete = packages.every((p) => p.reported);
    if (!complete)
      log(
        `Missing reports for ${packages
          .filter((p) => !p.reported)
          .map((p) => p.name)
          .join(", ")}. Nothing was written.`,
      );
    const merged = complete
      ? mergeReports({
          inputs: packages.map((p) => ({
            file: p.report,
            baseDir: join(root, p.dir),
          })),
          root,
          output,
        })
      : null;
    return {
      root,
      script: options.script,
      packageManager,
      packages: packages.map((p) => ({
        name: p.name,
        dir: p.dir,
        status: p.status,
        reported: p.reported,
      })),
      scriptStatus,
      merged:
        merged === null
          ? null
          : { ...merged, inputs: packages.map((p) => p.name) },
    };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
