import { describeFields } from "./schema-fields.ts";
import {
  OUTPUT_FORMATS,
  type CommandDefinition,
  type FieldSpec,
  type InputSchema,
} from "./types.ts";

/**
 * A command after its definition has been checked.
 *
 * @public
 */
export interface Command {
  readonly definition: CommandDefinition<InputSchema, unknown>;
  readonly fields: readonly FieldSpec[];
  /**
   * Words typed after the bin name to run the command: `["doctor"]`, or
   * `["npm", "trust"]` inside a group.
   */
  readonly path: readonly string[];
}

/**
 * Subcommands that share a parent word, e.g. `npm` in `bin npm bootstrap`.
 * Groups can hold groups: `bin npm trust ensure`.
 *
 * @public
 */
export interface CommandGroup {
  /** The last word of the group's path. */
  readonly name: string;
  /** Words typed after the bin name to reach the group. */
  readonly path: readonly string[];
  readonly summary: string;
  readonly description: string;
  /** Every command under the group, nested groups included, with full paths. */
  readonly commands: readonly Command[];
  /** Every group nested under this one, with full paths. */
  readonly groups: readonly CommandGroup[];
}

/** @public */
export interface CommandGroupDefinition {
  /** Group name, as typed after the bin name. Kebab case. */
  readonly name: string;
  /** One line, shown in command lists. */
  readonly summary: string;
  /** What the commands in the group are for. Shown in `--help` and `--skill`. */
  readonly description: string;
  /** Commands and nested groups. At least one. */
  readonly commands: readonly (Command | CommandGroup)[];
}

const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const USE_WHEN = /^Use when\b/;

/** Checks text that tells an agent when to use something. */
export function requireUseWhen(subject: string, value: string): void {
  if (!USE_WHEN.test(value.trim())) {
    throw new Error(`${subject}: useWhen must start with "Use when".`);
  }
}

function requireText(commandName: string, label: string, value: string): void {
  if (value.trim() === "") {
    throw new Error(`Command '${commandName}': ${label} must not be empty.`);
  }
}

/**
 * Defines a subcommand. Throws if it is not self-documenting: every
 * field needs a description, and there must be at least two examples.
 *
 * @public
 */
export function defineCommand<S extends InputSchema, T>(
  definition: CommandDefinition<S, T>,
): Command {
  const { name } = definition;
  if (!NAME.test(name)) {
    throw new Error(`Command '${name}': name must be kebab case.`);
  }
  requireText(name, "summary", definition.summary);
  requireText(name, "description", definition.description);
  requireUseWhen(`Command '${name}'`, definition.useWhen);
  if (definition.examples.length < 2) {
    throw new Error(`Command '${name}': at least two examples are required.`);
  }
  definition.examples.forEach((example, i) => {
    requireText(
      name,
      `example ${String(i + 1)} description`,
      example.description,
    );
  });
  for (const [format, spec] of Object.entries(definition.formats ?? {})) {
    if (!NAME.test(format) || (OUTPUT_FORMATS as string[]).includes(format)) {
      throw new Error(
        `Command '${name}': format '${format}' must be kebab case and not a built-in format.`,
      );
    }
    requireText(name, `format '${format}' description`, spec.description);
  }
  const fields = describeFields(
    name,
    definition.input,
    definition.positionals ?? [],
  );
  return { definition, fields, path: [name] };
}

function isGroup(entry: Command | CommandGroup): entry is CommandGroup {
  return !("definition" in entry);
}

function prefixCommand(word: string, command: Command): Command {
  return { ...command, path: [word, ...command.path] };
}

function prefixGroup(word: string, group: CommandGroup): CommandGroup {
  return {
    ...group,
    path: [word, ...group.path],
    commands: group.commands.map((c) => prefixCommand(word, c)),
    groups: group.groups.map((g) => prefixGroup(word, g)),
  };
}

/**
 * Groups commands under one parent word: `bin <group> <command>`. Groups
 * can nest.
 *
 * @public
 */
export function defineCommandGroup(
  definition: CommandGroupDefinition,
): CommandGroup {
  const { name } = definition;
  if (!NAME.test(name)) {
    throw new Error(`Command group '${name}': name must be kebab case.`);
  }
  requireText(name, "summary", definition.summary);
  requireText(name, "description", definition.description);
  if (definition.commands.length === 0) {
    throw new Error(
      `Command group '${name}': at least one command is required.`,
    );
  }
  const commands: Command[] = [];
  const groups: CommandGroup[] = [];
  for (const entry of definition.commands) {
    if (isGroup(entry)) {
      const nested = prefixGroup(name, entry);
      groups.push(nested, ...nested.groups);
      commands.push(...nested.commands);
    } else {
      commands.push(prefixCommand(name, entry));
    }
  }
  return {
    name,
    path: [name],
    summary: definition.summary,
    description: definition.description,
    commands,
    groups,
  };
}
