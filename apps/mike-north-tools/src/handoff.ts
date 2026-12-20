import { spawn } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/** Set on the child of a handoff to the directory of the copy that handed off. */
export const HANDOFF_ENV = "MIKE_NORTH_TOOLS_HANDOFF_FROM";
/** Set to 1 to always run the copy that was invoked. */
export const NO_LOCAL_ENV = "MIKE_NORTH_TOOLS_NO_LOCAL";

export interface LocalCopy {
  readonly dir: string;
  readonly bin: string;
  readonly version: string;
}

export interface FindLocalCopyOptions {
  readonly packageName: string;
  readonly binName: string;
  readonly cwd: string;
  /** Directory of the running copy. */
  readonly selfDir: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}

interface Manifest {
  readonly version?: string;
  readonly bin?: string | Readonly<Record<string, string>>;
}

/**
 * Walks up from `cwd` looking for `node_modules/<name>/package.json`, as
 * Node resolution does, but without NODE_PATH or global folders.
 */
function findInNodeModules(cwd: string, name: string): string | undefined {
  let dir = resolve(cwd);
  for (;;) {
    const candidate = join(dir, "node_modules", name, "package.json");
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/**
 * Finds a copy of this package that resolves from `cwd` (e.g. a project's
 * pinned devDependency) and is not the running copy. Returns undefined when
 * there is none, when this process is already a handoff, or when opted out.
 */
export function findLocalCopy(
  options: FindLocalCopyOptions,
): LocalCopy | undefined {
  const { env } = options;
  if (env[HANDOFF_ENV] !== undefined || env[NO_LOCAL_ENV] === "1")
    return undefined;

  const manifestPath = findInNodeModules(options.cwd, options.packageName);
  if (manifestPath === undefined) return undefined;
  const dir = realpathSync(dirname(manifestPath));
  if (dir === realpathSync(options.selfDir)) return undefined;

  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Manifest;
  const binPath =
    typeof manifest.bin === "string"
      ? manifest.bin
      : manifest.bin?.[options.binName];
  if (binPath === undefined) return undefined;
  const bin = resolve(dir, binPath);
  // An unbuilt workspace link has no bin yet; run the invoked copy instead.
  if (!existsSync(bin)) return undefined;
  return { dir, bin, version: manifest.version ?? "unknown" };
}

/** Runs the local copy with the same arguments and resolves to its exit code. */
export function runLocalCopy(
  copy: LocalCopy,
  argv: readonly string[],
  selfDir: string,
  env: Readonly<Record<string, string | undefined>>,
): Promise<number> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [copy.bin, ...argv], {
      stdio: "inherit",
      env: { ...env, [HANDOFF_ENV]: selfDir },
    });
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (signal !== null) {
        process.kill(process.pid, signal);
        return;
      }
      resolvePromise(code ?? 1);
    });
  });
}
