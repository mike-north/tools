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
import { resolve } from "node:path";
import { z } from "zod";

/** Keep project-controlled text from changing the layout of terminal diagnostics. */
function quoteDiagnostic(message: string): string {
  return message.replace(
    /[\p{Cc}\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/gu,
    (char) =>
      char === "\n" || char === "\r" || char === "\t"
        ? JSON.stringify(char).slice(1, -1)
        : `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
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
        since: "0.4.0",
        summary: "Check a project against shared standards",
        useWhen:
          "Use when checking a repository for drift from the shared project standards, locally or in CI.",
        description:
          "Checks the project against shared standards without changing it. Run from the project root or pass --root. Exits 0 when no errors are found, 1 when findings include errors, and 2 on usage or runtime errors.",
        input: z.object({
          root: z
            .string()
            .min(1)
            .optional()
            .describe("Project root (defaults to the current directory)"),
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
        run: ({ root }, { cwd, format }) => {
          try {
            // Match the standalone bin and let the library inspect an explicit absolute root.
            return runDoctor(resolve(cwd, root ?? "."));
          } catch (error) {
            // JSON and TOON carry structured diagnostics through their own encoders.
            if (
              format === "json" ||
              format === "toon" ||
              !(error instanceof Error)
            )
              throw error;
            throw new Error(quoteDiagnostic(error.message), { cause: error });
          }
        },
        render: (report: DoctorReport) => formatText(report.results),
        exitCode: (report: DoctorReport) => (report.failed ? 1 : 0),
      }),
    ],
  });
}
