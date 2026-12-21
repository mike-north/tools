import { existsSync, readFileSync } from "node:fs";
import { matchesGlob, resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import type { WorkspacePackage } from "../../workspace/workspace.ts";

export const DEFAULT_LAYERS_FILE = ".package-layers.yml";

const layersFile = z.object({
  layers: z
    .array(
      z.object({
        name: z.string().min(1),
        packages: z.array(z.string().min(1)).min(1),
      }),
    )
    .min(1),
});

export interface Layer {
  readonly name: string;
  /** Package name globs, as written in the file. */
  readonly globs: readonly string[];
}

/** Layers from the file, lowest first. */
export function readLayers(cwd: string, file: string): readonly Layer[] {
  const path = resolve(cwd, file);
  if (!existsSync(path)) {
    throw new Error(
      `${file} does not exist. Declare the layers there, lowest first:\n\nlayers:\n  - name: foundation\n    packages: ["@scope/util-*"]\n  - name: app\n    packages: ["@scope/app-*"]`,
    );
  }
  const parsed = layersFile.safeParse(parseYaml(readFileSync(path, "utf8")));
  if (!parsed.success) {
    throw new Error(
      `${file} is not a valid layers file: ${parsed.error.issues
        .map((i) => `${i.path.join(".") || "(top level)"}: ${i.message}`)
        .join("; ")}`,
    );
  }
  const names = new Set<string>();
  for (const layer of parsed.data.layers) {
    if (names.has(layer.name)) {
      throw new Error(`${file}: layer "${layer.name}" is declared twice.`);
    }
    names.add(layer.name);
  }
  return parsed.data.layers.map((l) => ({ name: l.name, globs: l.packages }));
}

export interface LayeredPackages {
  readonly layers: readonly {
    readonly name: string;
    readonly packages: readonly WorkspacePackage[];
  }[];
  /** Package name to the index of its layer. */
  readonly layerOf: ReadonlyMap<string, number>;
  /** Packages that match no layer. */
  readonly unlayered: readonly WorkspacePackage[];
  /** Globs that match no package, as `layer: glob`. */
  readonly unmatchedGlobs: readonly string[];
}

/** Puts each package in the layer whose globs match its name. */
export function assignLayers(
  layers: readonly Layer[],
  packages: readonly WorkspacePackage[],
): LayeredPackages {
  const layerOf = new Map<string, number>();
  const members: WorkspacePackage[][] = layers.map(() => []);
  const unlayered: WorkspacePackage[] = [];
  for (const pkg of packages) {
    const matching = layers
      .map((layer, index) => ({ layer, index }))
      .filter(({ layer }) => layer.globs.some((g) => matchesGlob(pkg.name, g)));
    const [first, second] = matching;
    if (first === undefined) {
      unlayered.push(pkg);
      continue;
    }
    if (second !== undefined) {
      throw new Error(
        `${pkg.name} is in more than one layer: ${matching.map((m) => m.layer.name).join(", ")}. Make the globs not overlap.`,
      );
    }
    layerOf.set(pkg.name, first.index);
    members[first.index]?.push(pkg);
  }
  const unmatchedGlobs = layers.flatMap((layer) =>
    layer.globs
      .filter((g) => !packages.some((p) => matchesGlob(p.name, g)))
      .map((g) => `${layer.name}: ${g}`),
  );
  return {
    layers: layers.map((layer, i) => ({
      name: layer.name,
      packages: members[i] ?? [],
    })),
    layerOf,
    unlayered,
    unmatchedGlobs,
  };
}
