import {
  defineCommand,
  defineCommandGroup,
  type CommandGroup,
} from "@mike-north-tools/cli";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import { mergeReports, renderMerge, type MergeReport } from "./merge.ts";
import {
  monorepoMerge,
  PACKAGE_MANAGERS,
  type MonorepoMergeReport,
} from "./monorepo.ts";
import { findWorkspace } from "../../workspace/workspace.ts";

/** The workspace root, or the current folder where there is no package.json. */
function defaultRoot(cwd: string): string {
  try {
    return findWorkspace(cwd).root;
  } catch {
    return cwd;
  }
}

function mergeCommand() {
  return defineCommand({
    name: "merge",
    since: "0.3.0",
    summary: "Merge SARIF reports into one file with repo-relative paths",
    useWhen:
      "Use when several tools or jobs each wrote a SARIF report (or an ESLint JSON report) and one file is needed, for example for a single GitHub Code Scanning upload with paths that do not depend on the CI runner.",
    description:
      "Reads each report, which is a SARIF log from any tool or an ESLint JSON report (plain, or with metadata), and writes one SARIF 2.1.0 file. Runs of the same tool and analysis category (automationDetails.id) are combined, with rule metadata, artifacts and indexes merged and findings and invocations kept; runs whose rules live in tool extensions are kept apart; runs of different tools stay separate runs. Every file path is rewritten relative to the repository root (the workspace root found from the current folder, else the current folder, or --root); a relative path in a report is resolved against its uriBaseId when that is a file: URI, otherwise against that root (or, with --relative-to report, the folder holding that report; a warning says when a report outside the root has such paths), URI-encoded, and a path outside the root is an error. ESLint messages that are fatal and have no rule (parse errors) get the rule eslint/parse-error. If any report is missing or unreadable, nothing is written and an older output file is removed, so a partial analysis cannot be uploaded as a complete one. Exits 0 when the file was written, 2 on a usage error or missing report. To run a script in every monorepo package and merge what each writes, use `sarif monorepo-merge` instead.",
    input: z.object({
      reports: z
        .array(z.string().min(1))
        .min(1)
        .describe(
          "SARIF or ESLint JSON report files to merge. Put them before options that take a value",
        ),
      output: z
        .string()
        .min(1)
        .default("merged.sarif")
        .describe("File to write, relative to the current folder"),
      root: z
        .string()
        .min(1)
        .optional()
        .describe(
          "Folder that file paths are made relative to, and that relative paths in the reports are taken to be relative to. Default: the workspace root, else the current folder",
        ),
      relativeTo: z
        .enum(["root", "report"])
        .default("root")
        .describe(
          "What a relative path with no base in a report is relative to: the root, or the folder holding that report (for per-package reports written inside each package)",
        ),
    }),
    positionals: ["reports"],
    examples: [
      {
        args: ["a.sarif", "b.sarif", "--output", "all.sarif"],
        description:
          "Merges two SARIF reports into all.sarif, with paths relative to the workspace root.",
      },
      {
        args: ["eslint-web.json", "codeql.sarif", "--root", "."],
        description:
          "Converts an ESLint JSON report, merges it with a CodeQL SARIF report, and makes paths relative to the current folder.",
      },
      {
        args: [
          "packages/a/eslint.sarif",
          "packages/b/eslint.sarif",
          "--relative-to",
          "report",
        ],
        description:
          "Merges per-package reports whose relative paths are relative to each package, so src/index.ts becomes packages/a/src/index.ts.",
      },
    ],
    agentNotes: [
      "Per-package reports with relative paths: a path such as src/index.ts means that package's own folder, so pass --relative-to report, or let `sarif monorepo-merge` run the packages and merge for you.",
    ],
    errorExitCode: 2,
    run: ({ reports, output, root, relativeTo }, { cwd, log }): MergeReport => {
      const resolvedRoot = resolve(cwd, root ?? defaultRoot(cwd));
      return mergeReports({
        inputs: reports.map((r) => ({
          file: resolve(cwd, r),
          baseDir:
            relativeTo === "report" ? dirname(resolve(cwd, r)) : resolvedRoot,
        })),
        root: resolvedRoot,
        output: resolve(cwd, output),
        warn: (message) => {
          log(`warning: ${message}`);
        },
      });
    },
    render: renderMerge,
  });
}

function monorepoMergeCommand() {
  return defineCommand({
    name: "monorepo-merge",
    since: "0.3.0",
    summary: "Run a script in every package and merge its reports as SARIF",
    useWhen:
      "Use when a monorepo's packages each lint or scan with their own script (such as check:eslint) and one complete SARIF file is wanted, for example for a single GitHub Code Scanning upload, while the script's pass or fail status is kept.",
    description:
      "Runs the script in every workspace package that defines it (the workspace root only in a repo that is not a workspace, since a root script usually fans out to the packages), with the package manager the repo uses (from package.json packageManager or the lockfile, or --package-manager). Each run is told where to write its report: the script arguments are --script-arg, and %report% stands for that package's report path (default: ESLint's --format=json-with-metadata --output-file=%report%). The reports, SARIF or ESLint JSON, are merged as `sarif merge` does, with paths relative to the workspace root (a relative path in a package's report is relative to that package). A script that fails does not stop the others; its status is kept and the command exits with 1. If any package wrote no report, nothing is written, an older output file is removed, and the command exits 1. Exits 0 when every script passed and the file was written, 2 on a usage error.",
    input: z.object({
      script: z
        .string()
        .min(1)
        .default("check:eslint")
        .describe("package.json script to run in each package that has it"),
      scriptArg: z
        .array(z.string())
        .min(1)
        .default(["--format=json-with-metadata", "--output-file=%report%"])
        .describe(
          "Argument passed to the script; repeat for several. %report% becomes the path the package must write its report to",
        ),
      output: z
        .string()
        .min(1)
        .default("merged.sarif")
        .describe("File to write, relative to the current folder"),
      packageManager: z
        .enum(PACKAGE_MANAGERS)
        .optional()
        .describe(
          "Package manager that runs the script. Default: from package.json packageManager or the lockfile",
        ),
    }),
    examples: [
      {
        args: ["--output", ".sarif/eslint.sarif"],
        description:
          "Runs check:eslint in every package that has it, writes the combined ESLint findings to .sarif/eslint.sarif, and exits 1 if any lint run failed.",
      },
      {
        args: [
          "--script",
          "scan",
          "--script-arg",
          "--sarif-out=%report%",
          "--package-manager",
          "npm",
        ],
        description:
          "Runs npm run scan --sarif-out=<report> in each package with a scan script and merges the SARIF files they write.",
      },
    ],
    agentNotes: [
      "The script's own output goes to stderr, so stdout is the result alone in every format.",
      "Upload the merged file with a Code Scanning step in CI; this command does not upload.",
    ],
    errorExitCode: 2,
    run: (
      { script, scriptArg, output, packageManager },
      { cwd, log },
    ): MonorepoMergeReport =>
      monorepoMerge(
        { script, scriptArgs: scriptArg, output, packageManager },
        cwd,
        log,
      ),
    render: (report) => {
      const lines = report.packages.map(
        (p) =>
          `${p.status === 0 && p.reported ? "✓" : "✗"} ${p.name}: ${p.reported ? `exit ${String(p.status)}` : "no report"}`,
      );
      lines.push(
        report.merged === null
          ? "Nothing written: a report is missing."
          : `Wrote ${report.merged.output ?? ""}: ${String(report.merged.findings)} findings from ${String(report.packages.length)} packages.`,
      );
      return lines.join("\n");
    },
    exitCode: (report) =>
      report.merged === null ? 1 : report.scriptStatus === 0 ? 0 : 1,
  });
}

export function sarifCommands(): CommandGroup {
  return defineCommandGroup({
    name: "sarif",
    summary: "Work with SARIF reports",
    description:
      "Commands for SARIF static-analysis reports: merging reports from many tools or monorepo packages into one file for code scanning.",
    commands: [mergeCommand(), monorepoMergeCommand()],
  });
}
