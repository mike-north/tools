import { createCli, type Cli } from "@mike-north-tools/cli";
import { doctorCommand } from "./commands/doctor.ts";
import { npmCommands } from "./commands/npm/index.ts";
import { skillAuditCommand } from "./commands/skill-audit/index.ts";
import { standardsCommands } from "./commands/standards.ts";
import { readPackageInfo } from "./package-info.ts";

export const BIN = "mike-north-tools";

export function buildCli(): Cli {
  const self = readPackageInfo();
  return createCli({
    name: BIN,
    version: self.version,
    description:
      "Mike North's development tools: checks and chores shared across his repos and machines.",
    useWhen:
      "Use when checking project standards or scanning a skills folder for secrets, making sure workspace packages exist on npm and trust their release workflow, or finding out which installed copy of these tools is running.",
    commands: [
      doctorCommand(self),
      npmCommands(),
      skillAuditCommand(),
      standardsCommands(),
    ],
  });
}
