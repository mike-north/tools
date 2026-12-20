// Generated from the command definitions by `pnpm generate`. Do not edit.

/**
 * Input for `mike-north-tools doctor`: Show which copy of the CLI is running and how it was chosen
 *
 * @remarks
 * Use when a command behaves unlike its docs, when a project pins a different version, or to check whether an agent was detected and which output format is the default.
 *
 * Reports the running version and install location, whether a global install handed off to a project's pinned copy, and whether an agent was detected (which makes TOON the default output format).
 *
 * @example
 * Prints the report as text, or as TOON when an agent runs it.
 * ```sh
 * mike-north-tools doctor
 * ```
 *
 * @example
 * Prints the report as JSON.
 * ```sh
 * mike-north-tools doctor --format json
 * ```
 *
 * @public
 */
export type DoctorInput = Record<string, never>;

/**
 * Input for `mike-north-tools skill-audit`: Scan a skills folder for secrets before it is committed
 *
 * @remarks
 * Use when adding or editing agent skills (.claude/skills or similar), before committing or publishing them, or in a pre-commit hook or CI job that guards a skills folder.
 *
 * Scans every file under a skills folder (default .claude/skills) for secrets, with rules from mazen160/secrets-patterns-db fetched at a pinned commit and cached per user, never written to the repo. Findings name the file, line and rule, never the matched text. Binary files, files over 512 KB, .git and node_modules are skipped. With --transient, also asks a model to flag task lists, dated status and other transient wording in the Markdown; those are warnings only. Exits 0 when clean, 1 when a possible secret is found, 2 on a usage or runtime error, including when the rules cannot be fetched.
 *
 * @example
 * Scans .claude/skills with the high-confidence rules at the pinned commit.
 * ```sh
 * mike-north-tools skill-audit
 * ```
 *
 * @example
 * Scans ./skills with medium- and high-confidence rules and prints JSON.
 * ```sh
 * mike-north-tools skill-audit skills --min-confidence medium --format json
 * ```
 *
 * @example
 * Also flags transient content with a model, and prints GitHub workflow annotations.
 * ```sh
 * mike-north-tools skill-audit --transient --format github
 * ```
 *
 * @public
 */
export interface SkillAuditInput {
  /**
   * Folder to audit. If it does not exist, the audit passes.
   *
   * @remarks
   * Positional argument 1.
   *
   * @defaultValue `".claude/skills"`
   */
  readonly path?: string;

  /**
   * Commit of mazen160/secrets-patterns-db to fetch the rules from
   *
   * @remarks
   * Option `--patterns-ref`.
   *
   * @defaultValue `"24984df1a3f78475132ed183cebce4452b601161"`
   */
  readonly patternsRef?: string;

  /**
   * Local rules-stable.yml to use instead of fetching (offline, tests)
   *
   * @remarks
   * Option `--patterns-file`.
   */
  readonly patternsFile?: string;

  /**
   * Lowest rule confidence to use
   *
   * @remarks
   * Option `--min-confidence`.
   *
   * @defaultValue `"high"`
   */
  readonly minConfidence?: "low" | "medium" | "high";

  /**
   * Also warn about transient content in skill Markdown, using a model. Sends skill text to the Anthropic API; needs ANTHROPIC_API_KEY
   *
   * @remarks
   * Option `--transient`.
   *
   * @defaultValue `false`
   */
  readonly transient?: boolean;

  /**
   * Model for the transient check
   *
   * @remarks
   * Option `--transient-model`.
   *
   * @defaultValue `"claude-haiku-5-5"`
   */
  readonly transientModel?: string;
}
