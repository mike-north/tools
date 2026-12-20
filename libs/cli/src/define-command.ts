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
  return { definition, fields };
}
