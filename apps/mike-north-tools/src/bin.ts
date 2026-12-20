#!/usr/bin/env node
import { isAgenticTui } from "is-agentic-tui";
import { BIN, buildCli } from "./cli.ts";
import { findLocalCopy, runLocalCopy } from "./handoff.ts";
import { readPackageInfo } from "./package-info.ts";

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
