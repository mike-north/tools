import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { workspaceGraph } from "../../workspace/graph.ts";
import type { Workspace } from "../../workspace/workspace.ts";
import { assignLayers, type Layer } from "./config.ts";

/** Labels of the groups this command owns start with this. */
const GROUP_LABEL_PREFIX = "package-layers:";

/** Config files syncpack reads that this command can write. */
const JSON_CONFIGS = [".syncpackrc.json", ".syncpackrc"] as const;
/** Config files syncpack reads that this command cannot edit. */
const OTHER_CONFIGS = [
  ".syncpackrc.yaml",
  ".syncpackrc.yml",
  ".syncpackrc.js",
  ".syncpackrc.cjs",
  ".syncpackrc.mjs",
  ".syncpackrc.ts",
  "syncpack.config.js",
  "syncpack.config.cjs",
  "syncpack.config.mjs",
  "syncpack.config.ts",
];

interface VersionGroup {
  readonly label?: string;
  readonly [key: string]: unknown;
}

export interface SyncpackEnsureReport {
  readonly configFile: string;
  readonly status:
    "created" | "updated" | "unchanged" | "would-create" | "would-update";
  /** The banned-dependency groups that the config holds for the layers. */
  readonly groups: readonly {
    readonly layer: string;
    readonly packages: readonly string[];
    readonly dependencies: readonly string[];
  }[];
  /** Packages in no layer, which no group covers. */
  readonly unlayered: readonly string[];
}

/**
 * For each layer, a group that bans its packages from depending on any package
 * in that layer or above. Package names are listed in full, so the groups say
 * exactly what `layers check` decides.
 */
function bannedGroups(
  workspace: Workspace,
  layers: readonly Layer[],
): {
  groups: VersionGroup[];
  report: SyncpackEnsureReport["groups"];
  unlayered: string[];
} {
  const assigned = assignLayers(layers, workspaceGraph(workspace).packages);
  const names = assigned.layers.map((l) => l.packages.map((p) => p.name));
  const report: {
    layer: string;
    packages: string[];
    dependencies: string[];
  }[] = [];
  names.forEach((packages, i) => {
    const dependencies = names.slice(i).flat();
    const layer = assigned.layers[i]?.name ?? "";
    if (packages.length > 0 && dependencies.length > 0) {
      report.push({ layer, packages, dependencies });
    }
  });
  return {
    groups: report.map((g) => ({
      label: `${GROUP_LABEL_PREFIX} ${g.layer} may depend only on lower layers`,
      packages: g.packages,
      dependencies: g.dependencies,
      // A package's own version is a "local" dependency; syncpack refuses to ban it.
      dependencyTypes: ["!local"],
      isBanned: true,
    })),
    report,
    unlayered: assigned.unlayered.map((p) => p.name),
  };
}

function findConfig(cwd: string, override: string | undefined): string {
  if (override !== undefined) return override;
  const json = JSON_CONFIGS.find((f) => existsSync(resolve(cwd, f)));
  if (json !== undefined) return json;
  const other = OTHER_CONFIGS.find((f) => existsSync(resolve(cwd, f)));
  if (other !== undefined) {
    throw new Error(
      `${other} is not JSON, so it cannot be edited. Use a JSON syncpack config (.syncpackrc.json), or point --syncpack-config at one.`,
    );
  }
  return ".syncpackrc.json";
}

/**
 * Makes the syncpack config hold the banned groups for the layers. Groups
 * whose label starts with `package-layers:` are replaced, and put first,
 * because syncpack applies the first group that matches a dependency. Every
 * other group is kept as it is.
 */
export function ensureSyncpack(
  workspace: Workspace,
  layers: readonly Layer[],
  options: { cwd: string; syncpackConfig: string | undefined; dryRun: boolean },
): SyncpackEnsureReport {
  const configFile = findConfig(options.cwd, options.syncpackConfig);
  const path = resolve(options.cwd, configFile);
  const exists = existsSync(path);
  const text = exists ? readFileSync(path, "utf8") : "{}\n";
  let config: Record<string, unknown>;
  try {
    config = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error(
      `${configFile} is not plain JSON (comments are not supported), so it cannot be edited.`,
    );
  }
  const existing = Array.isArray(config["versionGroups"])
    ? (config["versionGroups"] as VersionGroup[])
    : [];
  const others = existing.filter(
    (g) =>
      !(typeof g.label === "string" && g.label.startsWith(GROUP_LABEL_PREFIX)),
  );
  const { groups, report, unlayered } = bannedGroups(workspace, layers);
  const next = { ...config, versionGroups: [...groups, ...others] };
  const output = `${JSON.stringify(next, null, 2)}\n`;
  const same =
    exists && JSON.stringify(JSON.parse(text)) === JSON.stringify(next);
  let status: SyncpackEnsureReport["status"];
  if (same) status = "unchanged";
  else if (options.dryRun) status = exists ? "would-update" : "would-create";
  else {
    writeFileSync(path, output);
    status = exists ? "updated" : "created";
  }
  return { configFile, status, groups: report, unlayered };
}

export function renderSyncpackEnsure(report: SyncpackEnsureReport): string {
  const verb = {
    created: "Created",
    updated: "Updated",
    unchanged: "Already up to date:",
    "would-create": "Would create",
    "would-update": "Would update",
  }[report.status];
  const lines = [
    `${verb} ${report.configFile} with ${String(report.groups.length)} banned-dependency groups for the layers.`,
  ];
  for (const g of report.groups) {
    lines.push(
      `  ${g.layer}: ${String(g.packages.length)} packages may not depend on ${String(g.dependencies.length)} packages (its own layer and above)`,
    );
  }
  for (const name of report.unlayered) {
    lines.push(`· ${name} is in no layer, so no group covers it.`);
  }
  return lines.join("\n");
}
