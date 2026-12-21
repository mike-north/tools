import {
  defineCommand,
  defineCommandGroup,
  type CommandGroup,
} from "@mike-north-tools/cli";
import { z } from "zod";
import { findWorkspace } from "../../workspace/workspace.ts";
import { checkLayers, layersHold, renderLayersCheck } from "./check.ts";
import { DEFAULT_LAYERS_FILE, readLayers } from "./config.ts";
import { ensureSyncpack, renderSyncpackEnsure } from "./syncpack.ts";

const layersFile = z
  .string()
  .min(1)
  .default(DEFAULT_LAYERS_FILE)
  .describe("File that declares the layers, relative to the workspace root");

const FILE_FORMAT_NOTE = `The layers file lists layers lowest first, each with package-name globs:

layers:
  - name: foundation
    packages: ["@acme/types", "@acme/util-*"]
  - name: app
    packages: ["@acme/app-*"]

A package may depend only on packages in a lower layer. Depending on its own layer is not allowed: if a package needs a sibling, the sibling belongs in a lower layer, which makes a new layer. A layer never has to depend on the one below it. Globs match package names with path.matchesGlob, so "*" does not cross the "/" of a scope: use "@scope/*" or "**". A package must match only one layer.`;

function checkCommand() {
  return defineCommand({
    name: "check",
    since: "0.3.0",
    summary: "Check that no package depends on its own layer or a higher one",
    useWhen:
      "Use when a workspace is split into layers (low-level packages below higher-level ones) and a new or changed dependency must not point sideways or up, in CI, a git hook, or after editing a package.json.",
    description: `Reads the layers from ${DEFAULT_LAYERS_FILE} and the dependencies each workspace package declares in its package.json (dependencies, devDependencies, peerDependencies, optionalDependencies), and reports every dependency on a package in the same layer or a higher one. Packages in no layer also fail, so a new package cannot escape the rules. Private packages count; the workspace root does not. Read only; it works without syncpack. Exits 0 when every dependency points to a lower layer, 1 when one does not, 2 on a usage error.\n\n${FILE_FORMAT_NOTE}`,
    input: z.object({
      file: layersFile,
      allowUnlayered: z
        .boolean()
        .default(false)
        .describe(
          "Report packages in no layer without failing. By default each one fails the check",
        ),
    }),
    examples: [
      {
        args: [],
        description:
          "Checks every workspace package against the layers in .package-layers.yml.",
      },
      {
        args: [
          "--file",
          "docs/layers.yml",
          "--allow-unlayered",
          "--format",
          "json",
        ],
        description:
          "Uses another layers file, tolerates packages in no layer, and prints JSON.",
      },
    ],
    agentNotes: [
      "A same-layer violation means the dependency target is really a lower layer: move the target to a new layer below, or remove the dependency. Do not edit the layers file only to silence the check.",
    ],
    errorExitCode: 2,
    run: ({ file, allowUnlayered }, { cwd }) => {
      const workspace = findWorkspace(cwd);
      return checkLayers(workspace, readLayers(workspace.root, file), {
        file,
        allowUnlayered,
      });
    },
    render: renderLayersCheck,
    exitCode: (report) => (layersHold(report) ? 0 : 1),
  });
}

function ensureSyncpackCommand() {
  return defineCommand({
    name: "ensure-syncpack",
    since: "0.3.0",
    summary: "Make syncpack ban dependencies on the same layer or a higher one",
    useWhen:
      "Use when a workspace declares package layers and syncpack lint should enforce them, after adding a package or changing the layers file.",
    description: `Writes into the syncpack config one banned-dependency version group per layer, so \`syncpack lint\` reports any dependency from a package to its own layer or a higher one. Groups are labeled "package-layers:" and replaced on every run; other groups are kept, and the generated ones go first because syncpack applies the first group that matches. Package names are listed in full, so rerun it when packages are added or the layers file changes. Edits a JSON syncpack config (.syncpackrc.json or .syncpackrc, created if there is none). Do not run \`syncpack fix\` over banned groups blindly: it deletes the banned dependency from package.json. Exits 0 when the config already holds the groups (or was updated), 1 with --dry-run when it would change, 2 on a usage error.\n\n${FILE_FORMAT_NOTE}`,
    input: z.object({
      file: layersFile,
      syncpackConfig: z
        .string()
        .min(1)
        .optional()
        .describe(
          "Syncpack JSON config to edit. Default: .syncpackrc.json or .syncpackrc, created if neither exists",
        ),
      dryRun: z
        .boolean()
        .default(false)
        .describe("Report what would change; write nothing"),
    }),
    examples: [
      {
        args: [],
        description:
          "Updates the syncpack config so it bans upward and sideways dependencies for the layers in .package-layers.yml.",
      },
      {
        args: ["--dry-run", "--syncpack-config", "config/syncpack.json"],
        description:
          "Reports whether config/syncpack.json is out of date, writing nothing.",
      },
    ],
    agentNotes: [
      "After running it, run `syncpack lint` to see violations. `mntools layers check` explains each one and also covers packages in no layer.",
    ],
    errorExitCode: 2,
    run: ({ file, syncpackConfig, dryRun }, { cwd }) => {
      const workspace = findWorkspace(cwd);
      return ensureSyncpack(workspace, readLayers(workspace.root, file), {
        cwd: workspace.root,
        syncpackConfig,
        dryRun,
      });
    },
    render: renderSyncpackEnsure,
    exitCode: (report) =>
      report.status === "would-create" || report.status === "would-update"
        ? 1
        : 0,
  });
}

export function layersCommands(): CommandGroup {
  return defineCommandGroup({
    name: "layers",
    summary: "Keep package dependencies pointing down the layers",
    description:
      "Commands for a workspace whose packages sit in layers: a package may depend only on packages in lower layers. The layers are declared in .package-layers.yml.",
    commands: [checkCommand(), ensureSyncpackCommand()],
  });
}
