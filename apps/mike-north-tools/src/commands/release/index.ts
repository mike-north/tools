import {
  defineCommand,
  defineCommandGroup,
  type CommandGroup,
} from "@mike-north-tools/cli";
import { z } from "zod";
import {
  firstStable,
  firstStableHolds,
  renderFirstStable,
  renderFirstStableError,
  renderFirstStableGithub,
  type FirstStableReport,
} from "./first-stable.ts";

function checkFirstStableCommand() {
  return defineCommand({
    name: "check-first-stable",
    since: "0.2.0",
    summary: "Check that no package goes from 0.x to 1.0 by accident",
    useWhen:
      "Use when a pull request, version PR or release could move a package out of 0.x, such as a changeset with a major bump, and in CI before anything is published. Not for versions that are already stable.",
    description:
      "Compares each public workspace package's version with the base (the commit where this branch left the repository's default branch, or --base) and fails when a package goes from 0.x to 1.0 or later, or a new package starts at 1.0 or later. Also reads .changeset/*.md and fails when a changeset asks for a major bump on a package still on 0.x, since versioning it would produce 1.0.0. A package named with --allow may go stable. Reads git history, so in CI check out with fetch-depth: 0. Changesets `fixed`, `linked` and `ignore` groups are not read, so a major bump that drags a group of 0.x packages to 1.0.0 is only caught in the version PR, by the version comparison. After a merge, pass the commit before the push as --base, since the branch point of the default branch is itself. Exits 0 when no unallowed package goes stable, 1 when one does, 2 on a usage error.",
    input: z.object({
      allow: z
        .array(z.string().min(1))
        .default([])
        .describe(
          "A package that may go stable in this change; repeat for several",
        ),
      base: z
        .string()
        .min(1)
        .optional()
        .describe(
          "Git ref or commit to compare against. Default: the repository's default branch (origin/HEAD, else origin/main or main)",
        ),
    }),
    examples: [
      {
        args: [],
        description:
          "Fails if this branch takes any workspace package from 0.x to 1.0 or later, or has a major changeset for a 0.x package.",
      },
      {
        args: ["--base", "origin/release", "--allow", "@scope/core"],
        description:
          "Compares against origin/release and lets @scope/core go stable.",
      },
    ],
    agentNotes: [
      "Run it in the version PR and again before publishing. In a workflow run on push, pass the commit before the push as --base, for example --base ${{ github.event.before }}.",
      "A failure is not a bug to route around. Going to 1.0 is a decision for the package owner: ask before adding --allow.",
      "To go stable on purpose, put --allow <package> in the CI step in the same change that bumps the version, so the decision shows up in review. It can stay afterwards: a package that is already 1.x no longer counts.",
    ],
    errorExitCode: 2,
    formats: {
      github: {
        description:
          "GitHub Actions workflow annotations. The default when GITHUB_ACTIONS is true.",
        render: renderFirstStableGithub,
        renderError: renderFirstStableError,
        isDefault: (env) => env["GITHUB_ACTIONS"] === "true",
      },
    },
    run: ({ allow, base }, { cwd }) => firstStable({ allow, base }, cwd),
    render: renderFirstStable,
    exitCode: (report: FirstStableReport) => (firstStableHolds(report) ? 0 : 1),
  });
}

export function releaseCommands(): CommandGroup {
  return defineCommandGroup({
    name: "release",
    summary: "Guard releases of workspace packages",
    description:
      "Commands that check a change before it is released, such as keeping a package from reaching 1.0 by accident.",
    commands: [checkFirstStableCommand()],
  });
}
