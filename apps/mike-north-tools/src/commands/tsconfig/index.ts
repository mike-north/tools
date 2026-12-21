import {
  defineCommand,
  defineCommandGroup,
  type CommandGroup,
} from "@mike-north-tools/cli";
import { z } from "zod";
import { findWorkspace } from "../../workspace/workspace.ts";
import {
  ensureTsconfigPaths,
  pathsHold,
  renderTsconfigPaths,
} from "./paths.ts";
import { ROLLUPS } from "./rollup.ts";

function ensurePathsCommand() {
  return defineCommand({
    name: "ensure-paths",
    since: "0.3.0",
    summary:
      "Make each package's tsconfig resolve its workspace dependencies to their declaration rollup",
    useWhen:
      "Use when TypeScript packages in a monorepo should type-check against the alpha (or beta, public) declaration rollup of the workspace packages they depend on, after adding a dependency between workspace packages or changing an API Extractor config.",
    description:
      "For each workspace package with a tsconfig, sets compilerOptions.paths so every workspace package it declares as a dependency (dependencies, devDependencies, peerDependencies, optionalDependencies) maps to that package's declaration rollup for the chosen release tag. The rollup path comes from the dependency's own API Extractor config (dtsRollup, with extends and <projectFolder>, <packageName>, <unscopedPackageName> resolved), so it is wherever API Extractor writes it. Only declared dependencies get a path, so a package cannot import a workspace package it does not depend on, and a package never gets a path for itself. Comments in the tsconfig are kept. Entries keyed by anything other than a workspace package name are never touched. A path for a workspace package the package does not declare is reported as undeclared and removed only with --prune. A dependency with no rollup configured is an error, never a guess, unless --skip-without-rollup. paths are written relative to compilerOptions.baseUrl when the tsconfig sets one. A tsconfig that is not valid JSON is reported and left unchanged. The paths object may be reformatted (tabs or two spaces, as the file uses). Exits 0 when every path holds (or was written), 1 when one is wrong, missing, undeclared or an error (with --dry-run, when a write would be needed), 2 on a usage error.",
    input: z.object({
      tsconfig: z
        .string()
        .min(1)
        .default("tsconfig.json")
        .describe(
          "tsconfig file to edit in each package, relative to the package. Packages without it are skipped",
        ),
      rollup: z
        .enum(ROLLUPS)
        .default("alpha")
        .describe(
          "Which declaration rollup to point at, as API Extractor names them: alpha, beta, public or untrimmed",
        ),
      apiExtractorConfig: z
        .string()
        .min(1)
        .optional()
        .describe(
          "API Extractor config file, relative to each package. Default: config/api-extractor.json, then api-extractor.json",
        ),
      skipWithoutRollup: z
        .boolean()
        .default(false)
        .describe(
          "Skip a dependency whose API Extractor config writes no such rollup (a private app or test package) instead of failing",
        ),
      prune: z
        .boolean()
        .default(false)
        .describe(
          "Also remove paths for workspace packages the package does not declare as dependencies",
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
          "Points every package's tsconfig paths at the alpha rollups of the workspace packages it depends on.",
      },
      {
        args: [
          "--rollup",
          "public",
          "--tsconfig",
          "tsconfig.build.json",
          "--dry-run",
        ],
        description:
          "Reports which paths in each tsconfig.build.json would change to the public rollups, writing nothing.",
      },
      {
        args: ["--prune"],
        description:
          "Also removes paths for workspace packages a package no longer depends on.",
      },
    ],
    agentNotes: [
      "Build the dependencies first if their rollups must exist for the type-check; this command only writes tsconfig, it does not run API Extractor.",
      "Undeclared paths are reported, not removed, until --prune: look at them before pruning.",
    ],
    errorExitCode: 2,
    run: (options, { cwd }) =>
      ensureTsconfigPaths(findWorkspace(cwd), {
        tsconfig: options.tsconfig,
        rollup: options.rollup,
        apiExtractorConfig: options.apiExtractorConfig,
        dryRun: options.dryRun,
        prune: options.prune,
        skipWithoutRollup: options.skipWithoutRollup,
      }),
    render: renderTsconfigPaths,
    exitCode: (report) => (pathsHold(report) ? 0 : 1),
  });
}

export function tsconfigCommands(): CommandGroup {
  return defineCommandGroup({
    name: "tsconfig",
    summary: "Keep TypeScript config in step with the workspace",
    description:
      "Commands that keep tsconfig files in step with the workspace package graph.",
    commands: [ensurePathsCommand()],
  });
}
