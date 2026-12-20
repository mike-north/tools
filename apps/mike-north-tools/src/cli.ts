import { createCli, type Cli } from "@mike-north-tools/cli";
import { doctorCommand } from "./commands/doctor.ts";
import { readPackageInfo } from "./package-info.ts";

export const BIN = "mike-north-tools";

export function buildCli(): Cli {
  const self = readPackageInfo();
  return createCli({
    name: BIN,
    version: self.version,
    description: "Mike North's development tools",
    commands: [doctorCommand(self)],
  });
}
