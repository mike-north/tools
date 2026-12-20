import type { Command } from "./define-command.ts";
import { commandLine } from "./shell.ts";
import type { FieldSpec } from "./types.ts";

function pascal(name: string): string {
  return name.replace(/(^|-)([a-z0-9])/g, (_m, _dash: string, c: string) =>
    c.toUpperCase(),
  );
}

function escapeDoc(text: string): string {
  return text.replaceAll("*/", "*\\/");
}

/** Escapes `@` in prose, so TSDoc does not read it as a tag. */
function prose(text: string): string {
  return text.replaceAll("@", "\\@");
}

function docComment(lines: readonly string[], indent: string): string {
  const body = lines
    .flatMap((l) => escapeDoc(l).split("\n"))
    .map((l) => (l === "" ? `${indent} *` : `${indent} * ${l}`));
  return `${indent}/**\n${body.join("\n")}\n${indent} */`;
}

function fieldType(field: FieldSpec): string {
  const scalar =
    field.kind === "enum"
      ? (field.choices ?? []).map((c) => JSON.stringify(c)).join(" | ")
      : field.kind;
  if (!field.array) return scalar;
  return field.kind === "enum"
    ? `readonly (${scalar})[]`
    : `readonly ${scalar}[]`;
}

function fieldDoc(
  field: FieldSpec,
  positionals: readonly FieldSpec[],
): string[] {
  const where = field.positional
    ? `Positional argument ${String(positionals.indexOf(field) + 1)}${field.array ? " (variadic)" : ""}.`
    : `Option \`--${field.flag}\`.`;
  const lines = [prose(field.description), "", "@remarks", where];
  if (field.defaultValue !== undefined) {
    lines.push("", `@defaultValue \`${JSON.stringify(field.defaultValue)}\``);
  }
  return lines;
}

/** The name of the generated input interface for a command. */
function inputTypeName(command: Command): string {
  return `${pascal(command.path.join("-"))}Input`;
}

/**
 * TypeScript interfaces for every command's input, with TSDoc from the
 * schema descriptions, so API Extractor can report the CLI surface.
 * Describes what a caller passes: fields with defaults are optional.
 */
export function renderInputTypes(
  bin: string,
  commands: readonly Command[],
): string {
  const blocks = commands.map((command) => {
    const { definition, fields } = command;
    const positionals = fields.filter((f) => f.positional);
    const doc = docComment(
      [
        `Input for \`${[bin, ...command.path].join(" ")}\`: ${prose(definition.summary)}`,
        "",
        "@remarks",
        definition.useWhen,
        "",
        prose(definition.description),
        ...definition.examples.flatMap((e) => [
          "",
          "@example",
          prose(e.description),
          "```sh",
          commandLine([bin, ...command.path, ...e.args]),
          "```",
        ]),
        "",
        `@${definition.releaseTag ?? "public"}`,
      ],
      "",
    );
    const name = inputTypeName(command);
    if (fields.length === 0) {
      return `${doc}\nexport type ${name} = Record<string, never>;`;
    }
    const members = fields.map(
      (f) =>
        `${docComment(fieldDoc(f, positionals), "  ")}\n  readonly ${f.key}${f.optional ? "?" : ""}: ${fieldType(f)};`,
    );
    return `${doc}\nexport interface ${name} {\n${members.join("\n\n")}\n}`;
  });
  return `// Generated from the command definitions by \`pnpm generate\`. Do not edit.\n\n${blocks.join("\n\n")}\n`;
}
