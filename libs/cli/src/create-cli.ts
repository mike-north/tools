import {
  Argument,
  Command as Commander,
  CommanderError,
  Option,
} from "commander";
import type { z } from "zod";
import {
  requireUseWhen,
  type Command,
  type CommandGroup,
} from "./define-command.ts";
import {
  headline,
  optionSyntax,
  renderCliSkill,
  renderCommandSkill,
  renderGroupSkill,
  renderCommandPage,
  renderReferenceTable,
} from "./docs.ts";
import {
  COMPLETION_SHELLS,
  renderCompletion,
  type CompletionShell,
} from "./completion.ts";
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
  /**
   * Short "start here" recipes shown at the end of top-level `--help`:
   * what to run first for a common goal.
   */
  readonly startHere?: readonly {
    readonly goal: string;
    readonly run: string;
  }[];
  /** Commands, and groups of commands that share a parent word. */
  readonly commands: readonly (Command | CommandGroup)[];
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
  /** Every command, with the commands of each group flattened in. */
  readonly commands: readonly Command[];
  run(argv: readonly string[], context: RunContext): Promise<number>;
  /** Markdown table of every command, for the README. `link` gives each row's page. */
  referenceTable(link: (command: Command) => string): string;
  /** Markdown reference page for one command. */
  referencePage(command: Command): string;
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
      const missing =
        (issue.code === "too_small" &&
          issue.origin === "array" &&
          issue.minimum === 1) ||
        (issue.code === "invalid_type" && issue.input === undefined);
      const message = missing ? "required, but not given" : issue.message;
      return path === "" ? message : `${path}: ${message}`;
    })
    .join("\n");
}

function isGroup(entry: Command | CommandGroup): entry is CommandGroup {
  return !("definition" in entry);
}

function sameWords(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((word, i) => word === b[i]);
}

/** @public */
export function createCli(options: CliOptions): Cli {
  const { name: bin } = options;
  requireUseWhen(`CLI '${bin}'`, options.useWhen);
  const topGroups = options.commands.filter(isGroup);
  const groups = topGroups.flatMap((g) => [g, ...g.groups]);
  const commands = options.commands.flatMap((entry) =>
    isGroup(entry) ? entry.commands : [entry],
  );
  const seen = new Set<string>();
  for (const entry of options.commands) {
    const word = isGroup(entry) ? entry.name : entry.definition.name;
    if (word === "help" || word === "completion")
      throw new Error(`Reserved command name: ${word}`);
    if (seen.has(word)) throw new Error(`Duplicate command: ${word}`);
    seen.add(word);
  }
  const paths = new Set<string>();
  for (const words of [...commands, ...groups].map((c) => c.path.join(" "))) {
    if (paths.has(words)) throw new Error(`Duplicate command: ${words}`);
    paths.add(words);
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
    const skillGroup = groups.find(
      (g) =>
        argv.length === g.path.length + 1 &&
        argv[g.path.length] === "--skill" &&
        sameWords(g.path, argv.slice(0, g.path.length)),
    );
    if (skillGroup !== undefined) {
      out.stdout(renderGroupSkill(bin, skillGroup));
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
        `${
          options.startHere === undefined
            ? ""
            : `\nStart here:\n${options.startHere.map((e) => `  ${e.goal}\n      $ ${e.run}`).join("\n")}\n`
        }\nRun '${bin} <command> --help' for a command's options and examples.\nRun '${bin} --skill' or '${bin} <command> --skill' for agent instructions.`,
      )
      .exitOverride()
      .configureOutput({ writeOut: out.stdout, writeErr: out.stderr })
      .showSuggestionAfterError();

    program
      .command("completion")
      .summary("Print a shell completion script")
      .description(
        `Print a tab-completion script for bash, zsh or fish, generated from the commands, groups and options of ${bin}.`,
      )
      .addArgument(
        new Argument("<shell>", "Shell to complete for").choices(
          COMPLETION_SHELLS,
        ),
      )
      .addHelpText(
        "after",
        `\nExamples:\n  $ source <(${bin} completion bash)\n      Completes ${bin} in the current bash session. Add it to ~/.bashrc to keep it.\n  $ source <(${bin} completion zsh)\n      Completes ${bin} in the current zsh session, after compinit. Add it to ~/.zshrc to keep it.\n  $ ${bin} completion fish | source\n      Completes ${bin} in the current fish session. Save it to ~/.config/fish/completions/${bin}.fish to keep it.`,
      )
      .action((shell: CompletionShell) => {
        out.stdout(renderCompletion(bin, shell, options.commands));
        parsed = { kind: "done", code: 0 };
      });

    const parents = new Map<string, Commander>();
    for (const group of [...groups].sort(
      (x, y) => x.path.length - y.path.length,
    )) {
      const words = group.path.join(" ");
      const outer = parents.get(group.path.slice(0, -1).join(" ")) ?? program;
      parents.set(
        words,
        outer
          .command(group.name)
          .summary(group.summary)
          .description(group.description)
          .helpCommand(false)
          .addHelpText(
            "after",
            `\nRun '${bin} ${words} <command> --help' for a command's options and examples.\nRun '${bin} ${words} --skill' or '${bin} ${words} <command> --skill' for agent instructions.`,
          ),
      );
    }

    for (const command of commands) {
      const { definition, fields, path } = command;
      const parent = parents.get(path.slice(0, -1).join(" ")) ?? program;
      const sub = parent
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
            `Output format. Default here: ${chooseFormat(undefined, definition.formats, env, isAgent)} (human text for people, toon for AI agents)`,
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
                `  $ ${commandLine([bin, ...path, ...e.args])}\n      ${e.description}`,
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
    const parent = parents.get(argv.join(" "));
    if (parent !== undefined) {
      parent.outputHelp();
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
          `invalid arguments for '${command.path.join(" ")}':\n${issuesText(result.error.issues)}\nRun '${[bin, ...command.path].join(" ")} --help' for usage.`,
          undefined,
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

    referenceTable(link) {
      return renderReferenceTable(bin, commands, link);
    },

    referencePage(command) {
      return renderCommandPage(bin, command);
    },

    inputTypes() {
      return renderInputTypes(bin, commands);
    },

    checkExamples() {
      const problems: string[] = [];
      for (const command of commands) {
        for (const example of command.definition.examples) {
          const line = commandLine([bin, ...command.path, ...example.args]);
          const captured: string[] = [];
          const sink = (text: string): void => {
            captured.push(text);
          };
          const parsed = parse(
            [...command.path, ...example.args],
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
