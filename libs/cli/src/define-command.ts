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
 * Subcommands that share a parent word, e.g. `npm` in `bin npm trust`.
 *
 * @public
 */
export interface CommandGroup {
  readonly name: string;
  readonly summary: string;
  readonly description: string;
  /** The subcommands, with their paths under the group. */
  readonly commands: readonly Command[];
}

/** @public */
export interface CommandGroupDefinition {
  /** Group name, as typed after the bin name. Kebab case. */
  readonly name: string;
  /** One line, shown in command lists. */
  readonly summary: string;
  /** What the commands in the group are for. Shown in `--help` and `--skill`. */
  readonly description: string;
  /** At least one command. Groups do not nest. */
  readonly commands: readonly [Command, ...Command[]];
}

const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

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

/**
 * Groups commands under one parent word: `bin <group> <command>`.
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
  const commands = definition.commands.map((command) => {
    if (command.path.length !== 1) {
      throw new Error(
        `Command group '${name}': '${command.path.join(" ")}' is already in a group. Groups do not nest.`,
      );
    }
    return { ...command, path: [name, ...command.path] };
  });
  return {
    name,
    summary: definition.summary,
    description: definition.description,
    commands,
  };
}
