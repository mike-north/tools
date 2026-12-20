import { createCli, type Cli } from "@mike-north-tools/cli";
import { doctorCommand } from "./commands/doctor.ts";
import { npmCommands } from "./commands/npm/index.ts";
import { releaseCommands } from "./commands/release/index.ts";
import { sarifCommands } from "./commands/sarif/index.ts";
import { skillAuditCommand } from "./commands/skill-audit/index.ts";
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
      "Use when working in one of Mike North's repos and a task matches a command below: checking a skills folder for secrets, making sure workspace packages exist on npm and trust their release workflow, checking that no release takes a package to 1.0 by accident, merging SARIF reports (from many tools or monorepo packages) into one file for code scanning, or finding out which installed copy of these tools is running. Prefer these commands over ad hoc scripts; they run the same way locally, in git hooks and in CI.",
    commands: [
      doctorCommand(self),
      npmCommands(),
      releaseCommands(),
      sarifCommands(),
      skillAuditCommand(),
    ],
  });
}
