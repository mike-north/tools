import { workspaceGraph, type DependencyField } from "../../workspace/graph.ts";
import type { Workspace } from "../../workspace/workspace.ts";
import { assignLayers, type Layer } from "./config.ts";

interface LayerViolation {
  /** `higher-layer`: depends on a layer above. `same-layer`: depends on its own layer. */
  readonly kind: "higher-layer" | "same-layer";
  readonly from: string;
  readonly fromLayer: string;
  readonly to: string;
  readonly toLayer: string;
  readonly field: DependencyField;
}

export interface LayersCheckReport {
  readonly file: string;
  readonly layers: readonly {
    readonly name: string;
    readonly packages: readonly string[];
  }[];
  readonly violations: readonly LayerViolation[];
  /** Packages in no layer. */
  readonly unlayered: readonly string[];
  /** Globs that match no package, as `layer: glob`. */
  readonly unmatchedGlobs: readonly string[];
  readonly allowUnlayered: boolean;
}

/** Checks every declared dependency between workspace packages against the layers. */
export function checkLayers(
  workspace: Workspace,
  layers: readonly Layer[],
  options: { file: string; allowUnlayered: boolean },
): LayersCheckReport {
  const graph = workspaceGraph(workspace);
  const assigned = assignLayers(layers, graph.packages);
  const violations: LayerViolation[] = [];
  for (const edge of graph.edges) {
    const from = assigned.layerOf.get(edge.from.name);
    const to = assigned.layerOf.get(edge.to.name);
    if (from === undefined || to === undefined || to < from) continue;
    violations.push({
      kind: to === from ? "same-layer" : "higher-layer",
      from: edge.from.name,
      fromLayer: assigned.layers[from]?.name ?? "",
      to: edge.to.name,
      toLayer: assigned.layers[to]?.name ?? "",
      field: edge.field,
    });
  }
  return {
    file: options.file,
    layers: assigned.layers.map((l) => ({
      name: l.name,
      packages: l.packages.map((p) => p.name),
    })),
    violations,
    unlayered: assigned.unlayered.map((p) => p.name),
    unmatchedGlobs: assigned.unmatchedGlobs,
    allowUnlayered: options.allowUnlayered,
  };
}

export function layersHold(report: LayersCheckReport): boolean {
  return (
    report.violations.length === 0 &&
    (report.allowUnlayered || report.unlayered.length === 0)
  );
}

export function renderLayersCheck(report: LayersCheckReport): string {
  const lines: string[] = [];
  for (const v of report.violations) {
    lines.push(
      v.kind === "higher-layer"
        ? `✘ ${v.from} (${v.fromLayer}) depends on ${v.to} (${v.toLayer}), a higher layer, in ${v.field}.`
        : `✘ ${v.from} depends on ${v.to}, in ${v.field}. Both are in the ${v.fromLayer} layer. A package may depend only on lower layers: if ${v.from} needs ${v.to}, ${v.to} belongs in a lower layer, so you have found a new layer.`,
    );
  }
  for (const name of report.unlayered) {
    lines.push(
      `${report.allowUnlayered ? "·" : "✘"} ${name} is in no layer. Add it to ${report.file}.`,
    );
  }
  for (const entry of report.unmatchedGlobs) {
    lines.push(`· No package matches ${entry} in ${report.file}.`);
  }
  const count = report.layers.reduce((n, l) => n + l.packages.length, 0);
  lines.push(
    layersHold(report)
      ? `✔ ${String(count)} packages in ${String(report.layers.length)} layers; every dependency points to a lower layer.`
      : `${String(report.violations.length)} dependency violations, ${String(report.unlayered.length)} packages in no layer.`,
  );
  return lines.join("\n");
}
