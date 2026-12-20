import { describeFields } from "./schema-fields.ts";
import type { CommandDefinition, FieldSpec, InputSchema } from "./types.ts";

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
  const fields = describeFields(
    name,
    definition.input,
    definition.positionals ?? [],
  );
  return { definition, fields };
}
