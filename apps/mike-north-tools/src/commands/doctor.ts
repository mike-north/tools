import { defineCommand, type Command } from "@mike-north-tools/cli";
import { whichAgenticTui } from "is-agentic-tui";
import { z } from "zod";
import { HANDOFF_ENV, NO_LOCAL_ENV } from "../handoff.ts";
import type { PackageInfo } from "../package-info.ts";

export function doctorCommand(self: PackageInfo): Command {
  return defineCommand({
    name: "doctor",
    since: "0.1.0",
    summary: "Show which copy of the CLI is running and how it was chosen",
    useWhen:
      "Use when a command behaves unlike its docs, when a project pins a different version, or to check whether an agent was detected and which output format is the default.",
    description:
      "Reports the running version and install location, whether a global install handed off to a project's pinned copy, and whether an agent was detected (which makes TOON the default output format).",
    input: z.object({}),
    examples: [
      {
        args: [],
        description:
          "Prints the report as text, or as TOON when an agent runs it.",
      },
      { args: ["--format", "json"], description: "Prints the report as JSON." },
    ],
    agentNotes: [
      `If the version is not the one a project pins, check that the project has installed its dependencies. Set ${NO_LOCAL_ENV}=1 to skip the handoff to the pinned copy.`,
    ],
    run(_input, { env, format }) {
      const agent = whichAgenticTui();
      return {
        version: self.version,
        location: self.dir,
        handedOffFrom: env[HANDOFF_ENV] ?? null,
        agent: agent?.tool ?? null,
        format,
      };
    },
    render: (report) =>
      [
        `version:          ${report.version}`,
        `location:         ${report.location}`,
        `handed off from:  ${report.handedOffFrom ?? "(not a handoff)"}`,
        `agent:            ${report.agent ?? "(none detected)"}`,
        `format:           ${report.format}`,
      ].join("\n"),
  });
}
