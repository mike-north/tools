#!/usr/bin/env node
import { isAgenticTui } from "is-agentic-tui";
import { BIN, buildCli } from "./cli.ts";
import { findLocalCopy, runLocalCopy } from "./handoff.ts";
import { readPackageInfo } from "./package-info.ts";

// A reader that closes early (`mntools --help | head`) is not an error:
// stop writing and leave quietly, as other CLI tools do.
for (const stream of [process.stdout, process.stderr]) {
  stream.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EPIPE") process.exit(process.exitCode ?? 0);
    throw error;
  });
}

const argv = process.argv.slice(2);
const self = readPackageInfo();
const local = findLocalCopy({
  packageName: self.name,
  binName: BIN,
  cwd: process.cwd(),
  selfDir: self.dir,
  env: process.env,
});

process.exitCode = local
  ? await runLocalCopy(local, argv, self.dir, process.env)
  : await buildCli().run(argv, {
      cwd: process.cwd(),
      env: process.env,
      isAgent: isAgenticTui(),
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
    });
