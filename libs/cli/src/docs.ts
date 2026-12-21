import type { Command, CommandGroup } from "./define-command.ts";
import { commandLine } from "./shell.ts";
import type { FieldSpec } from "./types.ts";

/** Summary and "Use when" text: what a command list shows, like a skill description. */
export function headline(command: Command): string {
  const { summary, useWhen } = command.definition;
  return `${summary.trim().replace(/\.$/, "")}. ${useWhen.trim()}`;
}

function valueHint(field: FieldSpec): string {
  const base =
    field.kind === "enum" ? (field.choices ?? []).join("|") : field.key;
  return field.array ? `<${base}...>` : `<${base}>`;
}

function positionalHint(field: FieldSpec): string {
  const name = field.array ? `${field.key}...` : field.key;
  return field.optional ? `[${name}]` : `<${name}>`;
}

function usageLine(bin: string, command: Command): string {
  const positionals = command.fields
    .filter((f) => f.positional)
    .map(positionalHint);
  const hasOptions = command.fields.some((f) => !f.positional);
  return [
    bin,
    ...command.path,
    ...positionals,
    ...(hasOptions ? ["[options]"] : []),
  ].join(" ");
}

export function optionSyntax(field: FieldSpec): string {
  if (field.positional) return positionalHint(field);
  return field.kind === "boolean"
    ? `--${field.flag}`
    : `--${field.flag} ${valueHint(field)}`;
}

function fieldLine(field: FieldSpec): string {
  const facts: string[] = [];
  if (!field.optional) facts.push("required");
  if (field.defaultValue !== undefined)
    facts.push(`default: ${JSON.stringify(field.defaultValue)}`);
  const suffix = facts.length > 0 ? ` (${facts.join(", ")})` : "";
  return `- \`${optionSyntax(field)}\`: ${field.description}${suffix}`;
}

function heading(level: number, text: string): string {
  return `${"#".repeat(level)} ${text}`;
}

/** Markdown for one command, shared by `--skill` and the README reference. */
function renderCommandMarkdown(
  bin: string,
  command: Command,
  level: number,
): string {
  const { definition, fields } = command;
  const positionals = fields.filter((f) => f.positional);
  const options = fields.filter((f) => !f.positional);
  const sections = [
    heading(level, `\`${[bin, ...command.path].join(" ")}\``),
    headline(command),
    ...(definition.since === undefined
      ? []
      : [`_Added in ${bin} ${definition.since}._`]),
    definition.description,
    heading(level + 1, "Usage"),
    `\`\`\`sh\n${usageLine(bin, command)}\n\`\`\``,
  ];
  if (positionals.length > 0) {
    sections.push(
      heading(level + 1, "Arguments"),
      positionals.map(fieldLine).join("\n"),
    );
  }
  if (options.length > 0) {
    sections.push(
      heading(level + 1, "Options"),
      options.map(fieldLine).join("\n"),
    );
  }
  const formats = Object.entries(definition.formats ?? {});
  if (formats.length > 0) {
    sections.push(
      heading(level + 1, "Extra output formats"),
      formats
        .map(([name, f]) => `- \`--format ${name}\`: ${f.description}`)
        .join("\n"),
    );
  }
  sections.push(
    heading(level + 1, "Examples"),
    definition.examples
      .map(
        (e) =>
          `${e.description}\n\n\`\`\`sh\n${commandLine([bin, ...command.path, ...e.args])}\n\`\`\``,
      )
      .join("\n\n"),
  );
  return sections.join("\n\n");
}

const OUTPUT_NOTE =
  "Pass `--format human`, `--format json` or `--format toon`. TOON is a compact, token-efficient text encoding of the same data as `--format json`, made for AI agents to read; it is the default when an agent is detected, human text otherwise.";

export function renderCommandSkill(bin: string, command: Command): string {
  const { definition } = command;
  const notes = definition.agentNotes ?? [];
  const parts = [
    `---\nname: ${[bin, ...command.path].join("-")}\ndescription: ${headline(command)}\n---`,
    renderCommandMarkdown(bin, command, 1),
    `## Output\n\n${OUTPUT_NOTE}`,
  ];
  if (notes.length > 0) {
    parts.push(`## Notes\n\n${notes.map((n) => `- ${n}`).join("\n")}`);
  }
  return `${parts.join("\n\n")}\n`;
}

function commandList(bin: string, commands: readonly Command[]): string {
  return commands
    .map((c) => `- \`${[bin, ...c.path].join(" ")}\`: ${headline(c)}`)
    .join("\n");
}

export function renderGroupSkill(bin: string, group: CommandGroup): string {
  return `---
name: ${[bin, ...group.path].join("-")}
description: ${group.summary}
---

# \`${[bin, ...group.path].join(" ")}\`

${group.description}

## Commands

${commandList(bin, group.commands)}

Run \`${[bin, ...group.path].join(" ")} <command> --skill\` for how to use a command, or \`${[bin, ...group.path].join(" ")} <command> --help\` for its options.

## Output

${OUTPUT_NOTE}
`;
}

export function renderCliSkill(
  bin: string,
  description: string,
  useWhen: string,
  commands: readonly Command[],
): string {
  const list = commandList(bin, commands);
  return `---
name: ${bin}
description: ${description} ${useWhen}
---

# \`${bin}\`

${description}

${useWhen}

## Commands

${list}

Run \`${bin} <command> --skill\` for how to use a command, or \`${bin} <command> --help\` for its options.

## Output

${OUTPUT_NOTE}
`;
}

/** The command table of a README: one row per command, linking to its page. */
export function renderReferenceTable(
  bin: string,
  commands: readonly Command[],
  link: (command: Command) => string,
): string {
  if (commands.length === 0) return "_No commands yet._\n";
  const rows = commands.map(
    (c) =>
      `| [\`${[bin, ...c.path].join(" ")}\`](${link(c)}) | ${c.definition.since ?? ""} | ${headline(c).replaceAll("|", "\\|")} |`,
  );
  return `| Command | Since | What it does |\n| --- | --- | --- |\n${rows.join("\n")}\n`;
}

/** The reference page for one command. */
export function renderCommandPage(bin: string, command: Command): string {
  return `${renderCommandMarkdown(bin, command, 1)}\n`;
}
