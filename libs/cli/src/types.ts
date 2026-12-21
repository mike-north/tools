import type { z } from "zod";

/** @public */
export type OutputFormat = "human" | "json" | "toon";

export const OUTPUT_FORMATS: readonly OutputFormat[] = [
  "human",
  "json",
  "toon",
];

/**
 * One way to invoke a command, and what it does when invoked that way.
 *
 * @public
 */
export interface Example {
  /** Arguments after the subcommand name, e.g. `["--staged"]`. */
  readonly args: readonly string[];
  /** What the command does when invoked this way. */
  readonly description: string;
}

/**
 * At least two examples are required.
 *
 * @public
 */
export type Examples = readonly [Example, Example, ...Example[]];

/** @public */
export type InputSchema = z.ZodObject;

/** @public */
export type ReleaseTag = "public" | "beta" | "alpha";

/** @public */
export interface CommandContext {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** The output format in use: a built-in one or one of the command's `formats`. */
  readonly format: string;
  /**
   * Writes a progress or status line to stderr, so that stdout stays the
   * result alone in every format.
   */
  readonly log: (line: string) => void;
}

/**
 * An output format that one command adds beside `human`, `json` and `toon`.
 *
 * @public
 */
export interface CustomFormat<T> {
  /** One line, shown in `--help` and `--skill`. */
  readonly description: string;
  render(data: T): string;
  /** Renders a failure in this format. Defaults to the human error line. */
  renderError?(message: string): string;
  /**
   * Makes this format the default when it returns true, e.g. in a CI
   * environment. An explicit `--format` always wins.
   */
  isDefault?(env: Readonly<Record<string, string | undefined>>): boolean;
}

/** @public */
export interface CommandDefinition<S extends InputSchema, T> {
  /** Subcommand name, as typed after the bin name. Kebab case. */
  readonly name: string;
  /** One line, shown in command lists. */
  readonly summary: string;
  /**
   * When an agent or person should reach for this command, starting with
   * "Use when". Like a skill description: it is what top-level `--help`
   * lists, so it decides whether the command gets picked.
   */
  readonly useWhen: string;
  /** What the command does, in full. Shown in `--help` and `--skill`. */
  readonly description: string;
  readonly examples: Examples;
  /**
   * Arguments and options. Every field must have a description
   * (`.describe()`). Fields named in `positionals` are positional
   * arguments, in that order; the rest are `--kebab-case` options.
   */
  readonly input: S;
  readonly positionals?: readonly (keyof z.output<S> & string)[];
  /**
   * API Extractor release tag for the generated input interface.
   * Defaults to `public`.
   */
  readonly releaseTag?: ReleaseTag;
  /**
   * The version of the package that first shipped this command, such as
   * `0.3.0`. Shown in the README table and the command's page, so a reader
   * of the docs can tell whether their installed version has it.
   */
  readonly since?: string;
  /** Guidance for agents, rendered into `--skill`. */
  readonly agentNotes?: readonly string[];
  run(input: z.output<S>, context: CommandContext): T | Promise<T>;
  /** Renders the result for `--format human`. JSON and TOON come from the data. */
  render(data: T): string;
  /** Exit code for a result. Defaults to 0. */
  exitCode?(data: T): number;
  /** Exit code when `run` throws. Defaults to 1. */
  readonly errorExitCode?: number;
  /** Output formats this command adds, by name (kebab case). */
  readonly formats?: Readonly<Record<string, CustomFormat<T>>>;
}

/** @public */
export type FieldKind = "string" | "number" | "boolean" | "enum";

/** Parsed description of one input field. @public */
export interface FieldSpec {
  readonly key: string;
  readonly flag: string;
  readonly description: string;
  readonly kind: FieldKind;
  readonly array: boolean;
  readonly optional: boolean;
  readonly defaultValue: unknown;
  readonly choices: readonly string[] | undefined;
  readonly positional: boolean;
}
