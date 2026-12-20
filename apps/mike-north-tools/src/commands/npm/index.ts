import {
  defineCommand,
  defineCommandGroup,
  type CommandGroup,
} from "@mike-north-tools/cli";
import { z } from "zod";
import {
  claim,
  PLACEHOLDER_TAG,
  PLACEHOLDER_VERSION,
  renderClaim,
  type ClaimReport,
} from "./claim.ts";
import { npmCli, terminalAsk } from "./npm-cli.ts";

const claimInput = z.object({
  packages: z
    .array(z.string().min(1))
    .default([])
    .describe(
      "Package names to limit to. Default: every public package in the workspace",
    ),
  addTrustedPublisher: z
    .boolean()
    .default(false)
    .describe(
      "Also add a GitHub Actions trusted publisher to each package that has no matching one, claimed now or before",
    ),
  repo: z
    .string()
    .regex(/^[\w.-]+\/[\w.-]+$/, "must be owner/name")
    .optional()
    .describe(
      "GitHub repository (owner/name) to trust. Default: from each package's package.json repository, then the workspace root's",
    ),
  workflow: z
    .string()
    .regex(/^[\w.-]+\.ya?ml$/, "must be a .yml or .yaml file name")
    .default("release.yml")
    .describe("Workflow file under .github/workflows that publishes"),
  environment: z
    .string()
    .min(1)
    .optional()
    .describe("GitHub Actions environment the publishing job runs in"),
  check: z
    .boolean()
    .default(false)
    .describe("Report what is claimed and trusted; change nothing"),
  waitMinutes: z
    .number()
    .positive()
    .default(10)
    .describe(
      "Without a terminal to ask on, how long to wait for a newly published package to appear before failing",
    ),
});

function claimCommand() {
  return defineCommand({
    name: "claim",
    summary: "Claim every unclaimed npm name in the workspace",
    description: `Publishes a placeholder (${PLACEHOLDER_VERSION}, dist-tag ${PLACEHOLDER_TAG}) for each public workspace package that is not on npm yet, then waits until the registry serves it. With --add-trusted-publisher, also adds a GitHub Actions trusted publisher (repository from package.json, workflow release.yml) to each package that has no matching one, including packages claimed before, and verifies it with npm trust list. A package can have more than one trusted publisher config; a matching one is a config for the same repository and workflow file. Logs in to npm in the browser if needed. npm runs attached to the terminal, so its browser login and 2FA prompts work. Safe to re-run: finished steps are skipped. Exits 0 when every package is ready, 1 when one is not, 2 on a usage error. Needs npm 11.15 or later for npm trust; an older npm runs through npx npm@latest.`,
    input: claimInput,
    positionals: ["packages"],
    examples: [
      {
        args: [],
        description:
          "Claims every public workspace package that is not on npm yet.",
      },
      {
        args: ["--add-trusted-publisher"],
        description:
          "Claims unclaimed packages, then adds the GitHub trusted publisher for release.yml to every package that lacks it.",
      },
      {
        args: ["@scope/new-lib", "--add-trusted-publisher", "--check"],
        description:
          "Reports whether @scope/new-lib is claimed and has the trusted publisher, without changing anything.",
      },
    ],
    agentNotes: [
      "Publishing and npm trust need the package owner's npm login and 2FA in a browser. Run it in the owner's terminal, not unattended.",
      "Use --check first to see what would change. It still needs an npm login when --add-trusted-publisher is passed.",
      "If a run stops while waiting for a new package to appear, re-run the same command; it picks up where it left off.",
    ],
    run: (input, { cwd, log }) =>
      claim(input, {
        cwd,
        npm: npmCli(log),
        ask: terminalAsk,
        sleep: (ms) =>
          new Promise((resolve) => {
            setTimeout(resolve, ms);
          }),
        log,
      }),
    render: renderClaim,
    exitCode: (report: ClaimReport) =>
      report.packages.every((p) => p.ready) ? 0 : 1,
  });
}

export function npmCommands(): CommandGroup {
  return defineCommandGroup({
    name: "npm",
    summary: "Work with the npm registry",
    description:
      "Commands for the npm registry: claiming package names and setting up trusted publishing.",
    commands: [claimCommand()],
  });
}
