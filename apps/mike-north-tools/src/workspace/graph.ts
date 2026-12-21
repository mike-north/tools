import type { Workspace, WorkspacePackage } from "./workspace.ts";

/** The package.json fields that declare a dependency. */
const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
] as const;

export type DependencyField = (typeof DEPENDENCY_FIELDS)[number];

/** A package that declares a dependency on another workspace package. */
interface DependencyEdge {
  readonly from: WorkspacePackage;
  readonly to: WorkspacePackage;
  /** The package.json field that declares it. */
  readonly field: DependencyField;
  /** The version specifier as written, such as `workspace:*`. */
  readonly specifier: string;
}

export interface WorkspaceGraph {
  /** Packages in path order. The workspace root is left out. */
  readonly packages: readonly WorkspacePackage[];
  /** Declared dependencies between those packages, in package then field order. */
  readonly edges: readonly DependencyEdge[];
}

/**
 * The packages of a workspace and the dependencies they declare on each other,
 * read from their package.json files. Private packages are included, and the
 * workspace root is not: it holds tooling, not a layer of the code.
 *
 * An edge exists for every declared dependency whose name is a workspace
 * package, whatever the specifier. A package never depends on itself.
 */
export function workspaceGraph(workspace: Workspace): WorkspaceGraph {
  const packages = workspace.allPackages.filter((p) => p.dir !== ".");
  const byName = new Map(packages.map((p) => [p.name, p]));
  const edges: DependencyEdge[] = [];
  for (const from of packages) {
    for (const field of DEPENDENCY_FIELDS) {
      for (const [name, specifier] of Object.entries(
        from.manifest[field] ?? {},
      )) {
        const to = byName.get(name);
        if (to === undefined || to === from) continue;
        edges.push({ from, to, field, specifier });
      }
    }
  }
  return { packages, edges };
}
