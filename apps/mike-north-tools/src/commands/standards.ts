/** Exposes the shared standards checks through the CLI's reporting interface. */
import {
  formatText,
  runDoctor,
  type DoctorReport,
} from "@mike-north/standards-doctor";
import {
  defineCommand,
  defineCommandGroup,
  type CommandGroup,
} from "@mike-north-tools/cli";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";

/** A Git root defines the repo boundary; a package root supports projects without Git. */
function detectRoot(cwd: string): string {
  let nearestPackage: string | undefined;
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git"))) return dir;
    if (nearestPackage === undefined && existsSync(join(dir, "package.json")))
      nearestPackage = dir;
    if (dirname(dir) === dir) break;
  }
  if (nearestPackage === undefined)
    throw new Error(`No repository or package.json found above ${cwd}.`);
  return nearestPackage;
}

/** Groups standards operations under their shared subject. */
export function standardsCommands(): CommandGroup {
  return defineCommandGroup({
    name: "standards",
    summary: "Inspect project standards",
    description: "Commands for checking projects against shared standards.",
    commands: [
      defineCommand({
        name: "check",
        summary: "Check a project against shared standards",
        useWhen:
          "Use when checking a repository for drift from the shared project standards, locally or in CI.",
        description:
          "Checks the repository against shared project standards without changing it. The default root is the enclosing Git repository, or the nearest package when outside Git. Exits 0 when no errors are found, 1 when findings include errors, and 2 on usage or runtime errors.",
        input: z.object({
          root: z
            .string()
            .min(1)
            .optional()
            .describe(
              "Repository root; defaults to the enclosing Git repository or nearest package",
            ),
        }),
        examples: [
          {
            args: [],
            description: "Checks the current repository and prints findings.",
          },
          {
            args: ["--root", "../project", "--format", "sarif"],
            description: "Checks another project and prints a SARIF log.",
          },
        ],
        errorExitCode: 2,
        formats: {
          sarif: {
            description: "SARIF 2.1.0 log for code scanning.",
            render: (report: DoctorReport) =>
              JSON.stringify(report.log, null, 2),
          },
        },
        run: ({ root }, { cwd }) =>
          runDoctor(root === undefined ? detectRoot(cwd) : resolve(cwd, root)),
        render: (report: DoctorReport) => formatText(report.results),
        exitCode: (report: DoctorReport) => (report.failed ? 1 : 0),
      }),
    ],
  });
}
