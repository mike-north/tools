import { Command as Commander, CommanderError, Option } from "commander";
import type { z } from "zod";
import { requireUseWhen, type Command } from "./define-command.ts";
import {
  headline,
  optionSyntax,
  renderCliSkill,
  renderCommandSkill,
  renderReference,
} from "./docs.ts";
import { chooseFormat, formatData, formatNames } from "./format.ts";
import { renderInputTypes } from "./input-types.ts";
import { coerce } from "./schema-fields.ts";
import { commandLine } from "./shell.ts";
import type { CustomFormat } from "./types.ts";

/** @public */
export interface CliOptions {
  /** Bin name. */
  readonly name: string;
  readonly version: string;
  /** One line describing the whole CLI. */
  readonly description: string;
  /**
   * When to reach for this CLI at all, starting with "Use when". Top-level
   * `--help` is the activation surface for agents, so write it like a
   * skill description.
   */
  readonly useWhen: string;
  readonly commands: readonly Command[];
}

/** @public */
export interface RunContext {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Whether an agent is driving the CLI. Picks the default output format. */
  readonly isAgent: boolean;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

/** @public */
export interface Cli {
  readonly name: string;
  readonly commands: readonly Command[];
  run(argv: readonly string[], context: RunContext): Promise<number>;
  /** Markdown command reference, for the README. */
  reference(): string;
  /** TypeScript input interfaces for every command, for API Extractor. */
  inputTypes(): string;
  /** Problems with the commands' examples: each must parse and validate. */
  checkExamples(): string[];
}

/** Exit code for bad usage, as in sysexits EX_USAGE-ish convention used by git. */
const USAGE_ERROR = 2;

type Parsed =
  | { readonly kind: "done"; readonly code: number }
  | {
      readonly kind: "invoke";
      readonly command: Command;
      readonly format: string;
      readonly result: z.ZodSafeParseResult<Record<string, unknown>>;
    };

interface Output {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

function issuesText(issues: readonly z.core.$ZodIssue[]): string {
  return issues
    .map((issue) => {
      const path = issue.path.map(String).join(".");
      return path === "" ? issue.message : `${path}: ${issue.message}`;
    })
    .join("\n");
}

/** @public */
export function createCli(options: CliOptions): Cli {
  const { name: bin, commands } = options;
  requireUseWhen(`CLI '${bin}'`, options.useWhen);
  const seen = new Set<string>();
  for (const command of commands) {
    const commandName = command.definition.name;
    if (seen.has(commandName))
      throw new Error(`Duplicate command: ${commandName}`);
    seen.add(commandName);
  }

  function parse(
    argv: readonly string[],
    isAgent: boolean,
    env: Readonly<Record<string, string | undefined>>,
    out: Output,
  ): Parsed {
    if (argv.length === 1 && argv[0] === "--skill") {
      out.stdout(
        renderCliSkill(bin, options.description, options.useWhen, commands),
      );
      return { kind: "done", code: 0 };
    }

    let parsed: Parsed | undefined;
    const program = new Commander(bin)
      .description(`${options.description}\n\n${options.useWhen}`)
      .version(options.version, "-v, --version", "Print the version")
      .helpOption("-h, --help", "Show help")
      .helpCommand("help [command]", "Show help for a command")
      .addHelpText(
        "after",
        `\nRun '${bin} <command> --help' for a command's options and examples.\nRun '${bin} --skill' or '${bin} <command> --skill' for agent instructions.`,
      )
      .exitOverride()
      .configureOutput({ writeOut: out.stdout, writeErr: out.stderr })
      .showSuggestionAfterError();

    for (const command of commands) {
      const { definition, fields } = command;
      const sub = program
        .command(definition.name)
        .summary(headline(command))
        .description(`${definition.description}\n\n${definition.useWhen}`);
      const positionals = fields.filter((f) => f.positional);
      for (const field of positionals) {
        // Requiredness is enforced by the schema, so that `--skill` works without arguments.
        sub.argument(
          field.array ? `[${field.key}...]` : `[${field.key}]`,
          field.description,
        );
      }
      for (const field of fields.filter((f) => !f.positional)) {
        const option = new Option(optionSyntax(field), field.description);
        if (field.choices !== undefined) option.choices(field.choices);
        if (field.defaultValue !== undefined)
          option.default(field.defaultValue);
        sub.addOption(option);
      }
      sub
        .addOption(
          new Option(
            "--format <format>",
            `Output format (default: ${chooseFormat(undefined, definition.formats, env, isAgent)})`,
          ).choices(formatNames(definition.formats)),
        )
        .option(
          "--skill",
          "Print a skill file that teaches an agent to use this command",
        )
        .addHelpText(
          "after",
          `\nExamples:\n${definition.examples
            .map(
              (e) =>
                `  $ ${commandLine([bin, definition.name, ...e.args])}\n      ${e.description}`,
            )
            .join("\n")}`,
        )
        .action((...actionArgs: unknown[]) => {
          const self = actionArgs.at(-1) as Commander;
          const opts = self.opts<Record<string, unknown>>();
          if (opts["skill"] === true) {
            out.stdout(renderCommandSkill(bin, command));
            parsed = { kind: "done", code: 0 };
            return;
          }
          const raw: Record<string, unknown> = {};
          for (const field of fields) {
            const value = field.positional
              ? (self.processedArgs[positionals.indexOf(field)] as unknown)
              : opts[field.key];
            if (value !== undefined) raw[field.key] = coerce(field, value);
          }
          parsed = {
            kind: "invoke",
            command,
            format: chooseFormat(
              opts["format"] as string | undefined,
              definition.formats,
              env,
              isAgent,
            ),
            result: definition.input.safeParse(raw),
          };
        });
    }

    if (argv.length === 0) {
      out.stdout(program.helpInformation());
      return { kind: "done", code: 0 };
    }
    try {
      program.parse(argv, { from: "user" });
    } catch (error) {
      if (error instanceof CommanderError) {
        return { kind: "done", code: error.exitCode === 0 ? 0 : USAGE_ERROR };
      }
      throw error;
    }
    return parsed ?? { kind: "done", code: 0 };
  }

  function writeError(
    out: Output,
    format: string,
    message: string,
    details?: unknown,
    custom?: CustomFormat<unknown>,
  ): void {
    if (format === "json" || format === "toon") {
      out.stderr(formatData({ error: { message, details } }, format, String));
    } else if (custom?.renderError !== undefined) {
      const text = custom.renderError(message);
      out.stderr(text.endsWith("\n") ? text : `${text}\n`);
    } else {
      out.stderr(`${bin}: ${message}\n`);
    }
  }

  return {
    name: bin,
    commands,

    async run(argv, context) {
      const parsed = parse(argv, context.isAgent, context.env, context);
      if (parsed.kind === "done") return parsed.code;
      const { command, format, result } = parsed;
      const { definition } = command;
      const custom = definition.formats?.[format];
      if (!result.success) {
        writeError(
          context,
          format,
          `invalid arguments for '${definition.name}':\n${issuesText(result.error.issues)}`,
          result.error.issues,
          custom,
        );
        return USAGE_ERROR;
      }
      try {
        const data = await definition.run(result.data, {
          cwd: context.cwd,
          env: context.env,
          format,
          log: (line) => {
            context.stderr(line.endsWith("\n") ? line : `${line}\n`);
          },
        });
        context.stdout(
          formatData(
            data,
            format,
            (d) => definition.render(d),
            definition.formats,
          ),
        );
        return definition.exitCode?.(data) ?? 0;
      } catch (error) {
        writeError(
          context,
          format,
          error instanceof Error ? error.message : String(error),
          undefined,
          custom,
        );
        return definition.errorExitCode ?? 1;
      }
    },

    reference() {
      return renderReference(bin, commands);
    },

    inputTypes() {
      return renderInputTypes(bin, commands);
    },

    checkExamples() {
      const problems: string[] = [];
      for (const command of commands) {
        for (const example of command.definition.examples) {
          const line = commandLine([
            bin,
            command.definition.name,
            ...example.args,
          ]);
          const captured: string[] = [];
          const sink = (text: string): void => {
            captured.push(text);
          };
          const parsed = parse(
            [command.definition.name, ...example.args],
            false,
            {},
            {
              stdout: sink,
              stderr: sink,
            },
          );
          if (parsed.kind !== "invoke") {
            problems.push(
              `${line}: did not parse. ${captured.join("").trim()}`,
            );
          } else if (!parsed.result.success) {
            problems.push(`${line}: ${issuesText(parsed.result.error.issues)}`);
          }
        }
      }
      return problems;
    },
  };
}
