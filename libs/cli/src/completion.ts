import type { Command, CommandGroup } from "./define-command.ts";
import { formatNames } from "./format.ts";

export const COMPLETION_SHELLS = ["bash", "zsh", "fish"] as const;
export type CompletionShell = (typeof COMPLETION_SHELLS)[number];

/** Key of the root node. No command word can be `/`, so it never collides. */
const ROOT = "/";

interface Choice {
  readonly name: string;
  readonly description: string;
}

interface OptionNode extends Choice {
  /** Allowed values, `[]` when the option takes a free-form value, undefined for a switch. */
  readonly values: readonly string[] | undefined;
}

interface Node {
  /** Space-joined path words, or `/` for the root. */
  readonly key: string;
  readonly children: readonly Choice[];
  readonly options: readonly OptionNode[];
  /** Whether the command takes positional arguments, which are usually files. */
  readonly positional: boolean;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

const HELP: OptionNode = {
  name: "--help",
  description: "Show help",
  values: undefined,
};

function commandNode(command: Command): Node {
  const { definition, fields } = command;
  return {
    key: command.path.join(" "),
    children: [],
    positional: fields.some((f) => f.positional),
    options: [
      ...fields
        .filter((f) => !f.positional)
        .map((f) => ({
          name: `--${f.flag}`,
          description: oneLine(f.description),
          values: f.kind === "boolean" ? undefined : (f.choices ?? []),
        })),
      {
        name: "--format",
        description: "Output format",
        values: formatNames(definition.formats),
      },
      {
        name: "--skill",
        description:
          "Print a skill file that teaches an agent to use this command",
        values: undefined,
      },
      HELP,
    ],
  };
}

function nodesOf(entries: readonly (Command | CommandGroup)[]): Node[] {
  return entries.flatMap((entry) => {
    if ("definition" in entry) return [commandNode(entry)];
    const key = entry.path.join(" ");
    const own: Node = {
      key,
      positional: false,
      options: [HELP],
      children: [...entry.commands, ...entry.groups]
        .filter((c) => c.path.length === entry.path.length + 1)
        .map((c) => childChoice(c)),
    };
    return [
      own,
      ...nodesOf(
        [...entry.commands, ...entry.groups].filter(
          (c) => c.path.length === entry.path.length + 1,
        ),
      ),
    ];
  });
}

function childChoice(entry: Command | CommandGroup): Choice {
  return "definition" in entry
    ? {
        name: entry.definition.name,
        description: oneLine(entry.definition.summary),
      }
    : { name: entry.name, description: oneLine(entry.summary) };
}

function buildNodes(entries: readonly (Command | CommandGroup)[]): Node[] {
  const root: Node = {
    key: ROOT,
    positional: false,
    options: [
      {
        name: "--version",
        description: "Print the version",
        values: undefined,
      },
      HELP,
    ],
    children: [
      ...entries.map(childChoice),
      { name: "help", description: "Show help for a command" },
      { name: "completion", description: "Print a shell completion script" },
    ].map((c) => ({ name: c.name, description: c.description })),
  };
  const completion: Node = {
    key: "completion",
    positional: false,
    options: [HELP],
    children: COMPLETION_SHELLS.map((name) => ({
      name,
      description: `Completion script for ${name}`,
    })),
  };
  return [root, ...nodesOf(entries), completion];
}

/** Child words of each node and the options that take a value, as walked by every shell script. */
function transitions(
  nodes: readonly Node[],
): { from: string; word: string; to: string }[] {
  const keys = new Set(nodes.map((n) => n.key));
  const result: { from: string; word: string; to: string }[] = [];
  for (const node of nodes) {
    for (const child of node.children) {
      const to = node.key === ROOT ? child.name : `${node.key} ${child.name}`;
      if (keys.has(to)) result.push({ from: node.key, word: child.name, to });
    }
  }
  return result;
}

interface ValueOption {
  readonly key: string;
  readonly name: string;
  /** Allowed values, empty when the option takes a free-form value. */
  readonly values: readonly string[];
}

function valueOptions(nodes: readonly Node[]): ValueOption[] {
  return nodes.flatMap((node) =>
    node.options.flatMap((o) =>
      o.values === undefined
        ? []
        : [{ key: node.key, name: o.name, values: o.values }],
    ),
  );
}

function freeOptions(nodes: readonly Node[]): ValueOption[] {
  return valueOptions(nodes).filter((v) => v.values.length === 0);
}

/** Case arms that match the nodes whose commands take positional arguments. */
function positionalArms(nodes: readonly Node[]): string {
  return nodes
    .filter((n) => n.positional)
    .map((n) => `      ${sq(n.key)}) ;;`)
    .join("\n");
}

function enumOptions(nodes: readonly Node[]): ValueOption[] {
  return valueOptions(nodes).filter((v) => v.values.length > 0);
}

/** Single-quotes text for bash and zsh. */
function sq(text: string): string {
  return `'${text.replaceAll("'", `'\\''`)}'`;
}

/** Single-quotes text for fish, where `\\` and `\'` escape inside quotes. */
function fq(text: string): string {
  return `'${text.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`;
}

function ident(bin: string): string {
  return bin.replace(/[^A-Za-z0-9]/g, "_");
}

function walkCases(nodes: readonly Node[], indent: string): string {
  const lines = [
    ...transitions(nodes).map(
      (t) => `${indent}${sq(`${t.from}|${t.word}`)}) node=${sq(t.to)};;`,
    ),
    ...valueOptions(nodes).map(
      (v) => `${indent}${sq(`${v.key}|${v.name}`)}) skip=1;;`,
    ),
  ];
  return lines.join("\n");
}

function bashScript(bin: string, nodes: readonly Node[]): string {
  const fn = `_${ident(bin)}_complete`;
  const enums = enumOptions(nodes);
  return `# bash completion for ${bin}. Load it with: source <(${bin} completion bash)
${fn}() {
  local cur="\${COMP_WORDS[COMP_CWORD]}" prev="\${COMP_WORDS[COMP_CWORD-1]}"
  local node='${ROOT}' skip=0 i w
  # '=' is a word break in bash, so '--opt=<TAB>' arrives as '--opt' '='.
  if [[ "$cur" == "=" ]]; then cur=""; elif [[ "$prev" == "=" ]]; then prev="\${COMP_WORDS[COMP_CWORD-2]}"; fi
  for ((i = 1; i < COMP_CWORD; i++)); do
    w="\${COMP_WORDS[i]}"
    if ((skip)); then skip=0; continue; fi
    case "$node|$w" in
${walkCases(nodes, "      ")}
    esac
  done
  case "$node|$prev" in
${enums
  .map(
    (v) =>
      `    ${sq(`${v.key}|${v.name}`)}) COMPREPLY=($(compgen -W ${sq(v.values.join(" "))} -- "$cur")); return;;`,
  )
  .join("\n")}
${freeOptions(nodes)
  .map((v) => `    ${sq(`${v.key}|${v.name}`)}) return;;`)
  .join("\n")}
  esac
  local words
  if [[ "$cur" == -* ]]; then
    case "$node" in
${nodes.map((n) => `      ${sq(n.key)}) words=${sq(n.options.map((o) => o.name).join(" "))};;`).join("\n")}
    esac
  else
    case "$node" in
${nodes
  .filter((n) => n.children.length > 0)
  .map(
    (n) =>
      `      ${sq(n.key)}) words=${sq(n.children.map((c) => c.name).join(" "))};;`,
  )
  .join("\n")}
    esac
  fi
  COMPREPLY=($(compgen -W "$words" -- "$cur"))
  if ((\${#COMPREPLY[@]} == 0)); then
    case "$node" in
${positionalArms(nodes)}
      *) compopt +o default 2>/dev/null;;
    esac
  fi
}
complete -o default -F ${fn} ${bin}
`;
}

function zshScript(bin: string, nodes: readonly Node[]): string {
  const fn = `_${ident(bin)}`;
  const esc = (text: string): string => text.replaceAll(":", "\\:");
  const zsq = (name: string, description: string): string =>
    sq(`${esc(name)}:${esc(description)}`);
  const enums = enumOptions(nodes);
  return `#compdef ${bin}
# zsh completion for ${bin}. Load it with: source <(${bin} completion zsh)
${fn}() {
  local node='${ROOT}' skip=0 i w
  local cur="\${words[CURRENT]}" prev="\${words[CURRENT-1]}"
  for ((i = 2; i < CURRENT; i++)); do
    w="\${words[i]}"
    if ((skip)); then skip=0; continue; fi
    case "$node|$w" in
${walkCases(nodes, "      ")}
    esac
  done
  # '--opt=value' is one word in zsh.
  if [[ "$cur" == --*=* ]]; then
    local opt="\${cur%%=*}"
    case "$node|$opt" in
${enums
  .map(
    (v) =>
      `      ${sq(`${v.key}|${v.name}`)}) compset -P '*='; compadd -- ${v.values.map(sq).join(" ")}; return;;`,
  )
  .join("\n")}
    esac
    return
  fi
  case "$node|$prev" in
${enums
  .map(
    (v) =>
      `    ${sq(`${v.key}|${v.name}`)}) compadd -- ${v.values.map(sq).join(" ")}; return;;`,
  )
  .join("\n")}
${freeOptions(nodes)
  .map((v) => `    ${sq(`${v.key}|${v.name}`)}) _files; return;;`)
  .join("\n")}
  esac
  local -a items
  local files=0
  case "$node" in
${positionalArms(nodes).replaceAll(") ;;", ") files=1;;")}
  esac
  if [[ "$cur" == -* ]]; then
    case "$node" in
${nodes
  .map(
    (n) =>
      `      ${sq(n.key)}) items=(${n.options.map((o) => zsq(o.name, o.description)).join(" ")});;`,
  )
  .join("\n")}
    esac
    _describe -t options 'option' items
  else
    case "$node" in
${nodes
  .filter((n) => n.children.length > 0)
  .map(
    (n) =>
      `      ${sq(n.key)}) items=(${n.children.map((c) => zsq(c.name, c.description)).join(" ")});;`,
  )
  .join("\n")}
      *) items=();;
    esac
    if ((\${#items})); then _describe -t commands 'command' items; elif ((files)); then _files; fi
  fi
}
if [[ "\${funcstack[1]}" == "${fn}" ]]; then ${fn} "$@"; else compdef ${fn} ${bin}; fi
`;
}

function fishScript(bin: string, nodes: readonly Node[]): string {
  const fn = `__${ident(bin)}_node`;
  const when = (key: string): string => `-n ${fq(`test (${fn}) = ${fq(key)}`)}`;
  const lines: string[] = [
    `# fish completion for ${bin}. Load it with: ${bin} completion fish | source`,
    `function ${fn}`,
    `    set -l node ${fq(ROOT)}`,
    `    set -l skip 0`,
    `    set -l words (commandline -opc)`,
    `    set -e words[1]`,
    `    for w in $words`,
    `        if test $skip = 1`,
    `            set skip 0`,
    `            continue`,
    `        end`,
    `        switch "$node|$w"`,
    ...transitions(nodes).map(
      (t) =>
        `            case ${fq(`${t.from}|${t.word}`)}\n                set node ${fq(t.to)}`,
    ),
    ...valueOptions(nodes).map(
      (v) =>
        `            case ${fq(`${v.key}|${v.name}`)}\n                set skip 1`,
    ),
    `        end`,
    `    end`,
    `    echo $node`,
    `end`,
    ``,
    `complete -c ${bin} -f`,
  ];
  for (const node of nodes) {
    for (const child of node.children) {
      lines.push(
        `complete -c ${bin} ${when(node.key)} -a ${fq(child.name)} -d ${fq(child.description)}`,
      );
    }
    for (const option of node.options) {
      const flags = [
        `-l ${option.name.slice(2)}`,
        `-d ${fq(option.description)}`,
      ];
      if (option.values !== undefined) {
        flags.push(
          option.values.length > 0
            ? `-x -a ${fq(option.values.join(" "))}`
            : "-r -F",
        );
      }
      lines.push(`complete -c ${bin} ${when(node.key)} ${flags.join(" ")}`);
    }
    if (node.positional) lines.push(`complete -c ${bin} ${when(node.key)} -F`);
  }
  return `${lines.join("\n")}\n`;
}

/** Renders the completion script for a shell from the command tree. */
export function renderCompletion(
  bin: string,
  shell: CompletionShell,
  entries: readonly (Command | CommandGroup)[],
): string {
  const nodes = buildNodes(entries);
  if (shell === "bash") return bashScript(bin, nodes);
  if (shell === "zsh") return zshScript(bin, nodes);
  return fishScript(bin, nodes);
}
