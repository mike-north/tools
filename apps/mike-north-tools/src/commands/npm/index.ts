import {
  defineCommand,
  defineCommandGroup,
  type CommandGroup,
} from "@mike-north-tools/cli";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import {
  bootstrap,
  PLACEHOLDER_VERSION,
  renderBootstrap,
  type BootstrapReport,
} from "./bootstrap.ts";
import { npmCli, terminalAsk } from "./npm-cli.ts";
import type { Session } from "./session.ts";
import {
  ensureReady,
  renderTrustEnsure,
  trustEnsure,
  type TrustEnsureReport,
} from "./trust.ts";

const packages = z
  .array(z.string().min(1))
  .default([])
  .describe(
    "Names of the packages to act on. Put them before options that take several values",
  );

function session(cwd: string, log: (line: string) => void): Session {
  return {
    cwd,
    npm: npmCli(log),
    ask: terminalAsk,
    sleep: (ms, signal) =>
      delay(ms, undefined, signal === undefined ? {} : { signal }),
    log,
  };
}

function bootstrapCommand() {
  return defineCommand({
    name: "bootstrap",
    summary: "Make sure workspace packages exist on npm",
    useWhen:
      "Use when a new public package in the monorepo has never been published and needs its name on the npm registry before trusted publishing or the first release, or to check which packages are still missing.",
    description: `Publishes a placeholder (${PLACEHOLDER_VERSION}) for each named package, or with --all for each public workspace package, that is not on npm yet, so later releases, and trusted publishing, can use the name. Packages already on npm are skipped. Publishes one package at a time, since npm needs the terminal for 2FA, but starts watching the registry for each package as soon as it is published, so waiting overlaps with the publishes that follow. Waits until the registry serves a real version for every package; the 0.0.0-stage stub the registry creates at the start of a first publish does not count. Logs in to npm in the browser if needed. npm runs attached to the terminal, so its browser login and 2FA prompts work. Safe to re-run. Exits 0 when every package is on npm, 1 when one is not (with --dry-run, when one would be created), 2 on a usage error.`,
    input: z.object({
      packages,
      all: z
        .boolean()
        .default(false)
        .describe(
          "Act on every public workspace package; those already on npm are skipped. Without it, name the packages",
        ),
      tag: z
        .string()
        .min(1)
        .default("development")
        .describe(
          "Dist-tag for the placeholder, so the latest tag is left to real releases",
        ),
      dryRun: z
        .boolean()
        .default(false)
        .describe("Report what would be published; publish nothing"),
      waitMinutes: z
        .number()
        .positive()
        .default(10)
        .describe(
          "Without a terminal to ask on, how long to wait for a new package to appear before failing",
        ),
    }),
    positionals: ["packages"],
    examples: [
      {
        args: ["--all"],
        description:
          "Publishes a placeholder for every public workspace package that is not on npm yet.",
      },
      {
        args: ["--all", "--dry-run"],
        description:
          "Lists which public workspace packages are on npm and which would be created, publishing nothing.",
      },
      {
        args: ["@scope/new-lib", "--tag", "next"],
        description:
          "Publishes a placeholder for @scope/new-lib only, under the next dist-tag.",
      },
    ],
    agentNotes: [
      "Publishing needs the package owner's npm login and 2FA in a browser. Run it in the owner's terminal, not unattended.",
      "If a run stops while waiting for a new package to appear, re-run the same command; it picks up where it left off.",
      "Run `mntools npm trust ensure` afterwards to add the trusted publisher.",
    ],
    errorExitCode: 2,
    run: ({ packages: names, all, tag, dryRun, waitMinutes }, { cwd, log }) =>
      bootstrap(
        { packages: names, all, tag, dryRun, waitMinutes },
        session(cwd, log),
      ),
    render: renderBootstrap,
    exitCode: (report: BootstrapReport) =>
      report.packages.every((p) => p.status !== "would-create") ? 0 : 1,
  });
}

function trustEnsureCommand() {
  return defineCommand({
    name: "ensure",
    summary: "Make sure packages trust a CI workflow to publish them",
    useWhen:
      "Use when setting up npm trusted publishing for a package, adding a second publishing workflow, or checking that packages trust the workflow that releases them.",
    description:
      "For each named package (or every public workspace package with --all) that is on npm, makes sure a trusted publisher exists for the given CI workflow (default release.yml) in the repository (default: from package.json repository), and verifies it with npm trust list. A matching configuration, with the same repository, workflow file and environment, counts as done; a different one is left in place and the new one is added beside it. Nothing is revoked. Packages not on npm yet are reported; run `npm bootstrap` first. Needs npm 11.15 or later; an older npm runs through npx npm@latest. Exits 0 when every package is trusted, 1 when one is not or failed, 2 on a usage error.",
    input: z.object({
      packages,
      all: z
        .boolean()
        .default(false)
        .describe(
          "Act on every public workspace package. Without it, name the packages",
        ),
      provider: z
        .enum(["github"])
        .default("github")
        .describe("CI provider of the trusted publisher"),
      repository: z
        .string()
        .regex(/^[\w.-]+\/[\w.-]+$/, "must be owner/name")
        .optional()
        .describe(
          "Repository (owner/name) to trust. Default: each package's package.json repository, then the workspace root's",
        ),
      workflow: z
        .array(
          z
            .string()
            .regex(/^[\w.-]+\.ya?ml$/, "must be a .yml or .yaml file name"),
        )
        .min(1)
        .default(["release.yml"])
        .describe(
          "Workflow file under .github/workflows that publishes; repeat for several, each gets its own trusted publisher",
        ),
      environment: z
        .string()
        .min(1)
        .optional()
        .describe("GitHub Actions environment the publishing job runs in"),
      dryRun: z
        .boolean()
        .default(false)
        .describe(
          "Report what would be added; add nothing. Never logs in, opens a browser or prompts: without an existing npm login (and no 2FA needed to read) it stops with a message",
        ),
    }),
    positionals: ["packages"],
    examples: [
      {
        args: ["--all"],
        description:
          "Makes every public workspace package trust this repository's release.yml workflow.",
      },
      {
        args: ["--all", "--dry-run"],
        description:
          "Reports which packages already trust release.yml and which would get it, changing nothing.",
      },
      {
        args: [
          "@scope/new-lib",
          "--repository",
          "acme/tools",
          "--workflow",
          "release.yml",
          "canary.yml",
          "--environment",
          "npm",
        ],
        description:
          "Makes @scope/new-lib trust two workflows in acme/tools, both running in the npm environment.",
      },
    ],
    agentNotes: [
      "npm trust needs the package owner's npm login and 2FA in a browser. Run it in the owner's terminal, not unattended.",
      "A 409 Conflict from npm means an existing configuration overlaps the new one. Read `npm trust list <package>` before changing anything.",
    ],
    errorExitCode: 2,
    run: (
      { packages: names, all, repository, workflow, environment, dryRun },
      { cwd, log },
    ) =>
      trustEnsure(
        {
          packages: names,
          all,
          repository,
          workflows: workflow,
          environment,
          dryRun,
        },
        session(cwd, log),
      ),
    render: renderTrustEnsure,
    exitCode: (report: TrustEnsureReport) => (ensureReady(report) ? 0 : 1),
  });
}

export function npmCommands(): CommandGroup {
  return defineCommandGroup({
    name: "npm",
    summary: "Work with the npm registry",
    description:
      "Commands for the npm registry: making sure packages exist and trust their release workflow.",
    commands: [
      bootstrapCommand(),
      defineCommandGroup({
        name: "trust",
        summary: "Manage which CI workflows may publish a package",
        description:
          "Commands for npm trusted publishers: the CI workflows that npm lets publish a package without a token.",
        commands: [trustEnsureCommand()],
      }),
    ],
  });
}
