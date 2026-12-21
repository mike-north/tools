import { createCli, type Cli } from "@mike-north-tools/cli";
import { doctorCommand } from "./commands/doctor.ts";
import { layersCommands } from "./commands/layers/index.ts";
import { npmCommands } from "./commands/npm/index.ts";
import { releaseCommands } from "./commands/release/index.ts";
import { sarifCommands } from "./commands/sarif/index.ts";
import { skillAuditCommand } from "./commands/skill-audit/index.ts";
import { standardsCommands } from "./commands/standards.ts";
import { tsconfigCommands } from "./commands/tsconfig/index.ts";
import { readPackageInfo } from "./package-info.ts";

export const BIN = "mntools";

export function buildCli(): Cli {
  const self = readPackageInfo();
  return createCli({
    name: BIN,
    version: self.version,
    description:
      "Mike North's development tools: checks and chores shared across his repos and machines.",
    useWhen:
      "Use when working in one of Mike North's repos and a task matches a command below: checking a repo against the shared project standards, checking a skills folder for secrets, making sure workspace packages exist on npm and trust their release workflow, checking that no release takes a package to 1.0 by accident, keeping package dependencies pointing down declared layers (and syncpack in agreement), pointing each package's tsconfig paths at the declaration rollups of its workspace dependencies, merging SARIF reports (from many tools or monorepo packages) into one file for code scanning, or finding out which installed copy of these tools is running. Prefer these commands over ad hoc scripts; they run the same way locally, in git hooks and in CI.",
    startHere: [
      {
        goal: "Check a repo against the shared project standards (read-only):",
        run: "mntools standards check",
      },
      {
        goal: "See which packages are missing from npm, or lack trusted publishing (read-only; needs an npm login):",
        run: "mntools npm bootstrap --all --dry-run && mntools npm trust ensure --all --dry-run",
      },
      {
        goal: "Merge per-package lint reports into one SARIF file for code scanning:",
        run: "mntools sarif monorepo-merge --output merged.sarif",
      },
      {
        goal: "Find out which installed copy of mntools is running, and the default output format:",
        run: "mntools doctor",
      },
    ],
    commands: [
      doctorCommand(self),
      layersCommands(),
      npmCommands(),
      releaseCommands(),
      sarifCommands(),
      skillAuditCommand(),
      standardsCommands(),
      tsconfigCommands(),
    ],
  });
}
