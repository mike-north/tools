import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { parse as parseYaml } from "yaml";

/** The parts of a package.json that the workspace commands read. */
export interface Manifest {
  readonly name?: string;
  readonly version?: string;
  readonly private?: boolean;
  readonly description?: string;
  readonly license?: string;
  readonly repository?: string | { readonly url?: string };
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
  readonly workspaces?: string[] | { readonly packages?: string[] };
}

export interface WorkspacePackage {
  readonly name: string;
  /** Folder, relative to the workspace root ("." for the root). */
  readonly dir: string;
  readonly manifest: Manifest;
}

export interface Workspace {
  readonly root: string;
  /** The root package.json, private or not; empty when there is none. */
  readonly rootManifest: Manifest;
  /** Public packages: every package without `"private": true`. */
  readonly packages: readonly WorkspacePackage[];
  /** Every package with a name, private or not, root included. */
  readonly allPackages: readonly WorkspacePackage[];
}

function readManifest(dir: string): Manifest | undefined {
  const file = join(dir, "package.json");
  if (!existsSync(file)) return undefined;
  return JSON.parse(readFileSync(file, "utf8")) as Manifest;
}

/** Workspace globs from pnpm-workspace.yaml or package.json `workspaces`. */
function workspaceGlobs(dir: string): string[] | undefined {
  const pnpmFile = join(dir, "pnpm-workspace.yaml");
  if (existsSync(pnpmFile)) {
    const config = parseYaml(readFileSync(pnpmFile, "utf8")) as {
      packages?: unknown;
    } | null;
    const packages = config?.packages;
    return Array.isArray(packages)
      ? packages.filter((p): p is string => typeof p === "string")
      : [];
  }
  const workspaces = readManifest(dir)?.workspaces;
  if (workspaces === undefined) return undefined;
  return Array.isArray(workspaces)
    ? [...workspaces]
    : [...(workspaces.packages ?? [])];
}

/**
 * Finds the workspace that contains `cwd`: the nearest folder above it with
 * workspace globs, or else the nearest package.json, as a one-package
 * workspace.
 */
export function findWorkspace(cwd: string): Workspace {
  let nearestPackage: string | undefined;
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    const globs = workspaceGlobs(dir);
    if (globs !== undefined) return loadWorkspace(dir, globs);
    if (nearestPackage === undefined && existsSync(join(dir, "package.json")))
      nearestPackage = dir;
    if (dirname(dir) === dir) break;
  }
  if (nearestPackage === undefined) {
    throw new Error(`No package.json in ${cwd} or any folder above it.`);
  }
  return loadWorkspace(nearestPackage, []);
}

function loadWorkspace(root: string, globs: readonly string[]): Workspace {
  const include = globs.filter((g) => !g.startsWith("!"));
  const exclude = new Set(
    globs
      .filter((g) => g.startsWith("!"))
      .flatMap((g) => globSync(g.slice(1), { cwd: root })),
  );
  const dirs = [
    ".",
    ...globSync(include, { cwd: root, exclude: ["**/node_modules/**"] })
      .filter((d) => !exclude.has(d))
      .sort(),
  ];
  const allPackages: WorkspacePackage[] = [];
  for (const dir of dirs) {
    const manifest = readManifest(join(root, dir));
    if (manifest?.name === undefined) continue;
    allPackages.push({
      name: manifest.name,
      dir: relative(root, join(root, dir)) || ".",
      manifest,
    });
  }
  return {
    root,
    rootManifest: readManifest(root) ?? {},
    packages: allPackages.filter((p) => p.manifest.private !== true),
    allPackages,
  };
}

/**
 * `owner/name` of a GitHub repository from a package.json `repository`
 * field, or undefined if it is not on GitHub.
 */
export function githubRepo(
  repository: Manifest["repository"],
): string | undefined {
  const url = typeof repository === "string" ? repository : repository?.url;
  if (url === undefined) return undefined;
  const shorthand = /^(?:github:)?([\w.-]+\/[\w.-]+)$/.exec(url);
  if (shorthand?.[1] !== undefined) return shorthand[1].replace(/\.git$/, "");
  const full = /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url);
  return full?.[1];
}
