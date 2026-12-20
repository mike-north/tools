import type { z } from "zod";
import type { FieldKind, FieldSpec, InputSchema } from "./types.ts";

const RESERVED = new Set(["format", "skill", "help", "version"]);

function kebab(key: string): string {
  return key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

interface Unwrapped {
  readonly inner: z.ZodType;
  readonly optional: boolean;
  readonly defaultValue: unknown;
  readonly description: string | undefined;
}

function unwrap(schema: z.ZodType): Unwrapped {
  let current = schema;
  let optional = false;
  let defaultValue: unknown = undefined;
  let description = current.description;
  for (;;) {
    const def = current.def;
    if (def.type === "optional" || def.type === "nullable") {
      optional = true;
      current = (current as z.ZodOptional).unwrap() as z.ZodType;
    } else if (def.type === "default") {
      optional = true;
      defaultValue = (current as z.ZodDefault).def.defaultValue;
      current = (current as z.ZodDefault).unwrap() as z.ZodType;
    } else {
      break;
    }
    description ??= current.description;
  }
  return { inner: current, optional, defaultValue, description };
}

function scalarKind(
  schema: z.ZodType,
  key: string,
): { kind: FieldKind; choices?: string[] } {
  const type = schema.def.type;
  switch (type) {
    case "string":
    case "number":
    case "boolean":
      return { kind: type };
    case "enum":
      return {
        kind: "enum",
        choices: (schema as z.ZodEnum).options.map(String),
      };
    default:
      throw new Error(`Field '${key}': unsupported schema type '${type}'.`);
  }
}

export function describeFields(
  commandName: string,
  schema: InputSchema,
  positionals: readonly string[],
): FieldSpec[] {
  const shape = schema.shape as Record<string, z.ZodType>;
  for (const p of positionals) {
    if (!(p in shape)) {
      throw new Error(
        `Command '${commandName}': positional '${p}' is not in the input schema.`,
      );
    }
  }
  return Object.entries(shape).map(([key, fieldSchema]) => {
    const where = `Command '${commandName}', field '${key}'`;
    if (RESERVED.has(key)) {
      throw new Error(`${where}: '${key}' is reserved.`);
    }
    const { inner, optional, defaultValue, description } = unwrap(fieldSchema);
    if (description === undefined || description.trim() === "") {
      throw new Error(`${where}: add a description with .describe().`);
    }
    const array = inner.def.type === "array";
    const element = array
      ? unwrap((inner as z.ZodArray).element as z.ZodType).inner
      : inner;
    const { kind, choices } = scalarKind(element, key);
    const positional = positionals.includes(key);
    if (positional && positionals.at(-1) !== key && array) {
      throw new Error(`${where}: only the last positional can be an array.`);
    }
    return {
      key,
      flag: kebab(key),
      description,
      kind,
      array,
      optional,
      defaultValue,
      choices,
      positional,
    };
  });
}

/** Turns raw commander values into what the schema expects. */
export function coerce(field: FieldSpec, raw: unknown): unknown {
  if (raw === undefined || field.kind !== "number") return raw;
  return Array.isArray(raw) ? raw.map(Number) : Number(raw);
}
