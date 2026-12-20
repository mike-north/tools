// Generated from the command definitions by `pnpm generate`. Do not edit.

/**
 * Input for `mike-north-tools doctor`: Show which copy of the CLI is running and how it was chosen
 *
 * @remarks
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
 * Input for `mike-north-tools npm claim`: Claim every unclaimed npm name in the workspace
 *
 * @remarks
 * Publishes a placeholder (0.0.0-development.0, dist-tag development) for each public workspace package that is not on npm yet, then waits until the registry serves it. With --add-trusted-publisher, also adds a GitHub Actions trusted publisher (repository from package.json, workflow release.yml) to each package that has no matching one, including packages claimed before, and verifies it with npm trust list. A package can have more than one trusted publisher config; a matching one is a config for the same repository and workflow file. Logs in to npm in the browser if needed. npm runs attached to the terminal, so its browser login and 2FA prompts work. Safe to re-run: finished steps are skipped. Exits 0 when every package is ready, 1 when one is not, 2 on a usage error. Needs npm 11.15 or later for npm trust; an older npm runs through npx npm\@latest.
 *
 * @example
 * Claims every public workspace package that is not on npm yet.
 * ```sh
 * mike-north-tools npm claim
 * ```
 *
 * @example
 * Claims unclaimed packages, then adds the GitHub trusted publisher for release.yml to every package that lacks it.
 * ```sh
 * mike-north-tools npm claim --add-trusted-publisher
 * ```
 *
 * @example
 * Reports whether \@scope/new-lib is claimed and has the trusted publisher, without changing anything.
 * ```sh
 * mike-north-tools npm claim @scope/new-lib --add-trusted-publisher --check
 * ```
 *
 * @public
 */
export interface NpmClaimInput {
  /**
   * Package names to limit to. Default: every public package in the workspace
   *
   * @remarks
   * Positional argument 1 (variadic).
   *
   * @defaultValue `[]`
   */
  readonly packages?: readonly string[];

  /**
   * Also add a GitHub Actions trusted publisher to each package that has no matching one, claimed now or before
   *
   * @remarks
   * Option `--add-trusted-publisher`.
   *
   * @defaultValue `false`
   */
  readonly addTrustedPublisher?: boolean;

  /**
   * GitHub repository (owner/name) to trust. Default: from each package's package.json repository, then the workspace root's
   *
   * @remarks
   * Option `--repo`.
   */
  readonly repo?: string;

  /**
   * Workflow file under .github/workflows that publishes
   *
   * @remarks
   * Option `--workflow`.
   *
   * @defaultValue `"release.yml"`
   */
  readonly workflow?: string;

  /**
   * GitHub Actions environment the publishing job runs in
   *
   * @remarks
   * Option `--environment`.
   */
  readonly environment?: string;

  /**
   * Report what is claimed and trusted; change nothing
   *
   * @remarks
   * Option `--check`.
   *
   * @defaultValue `false`
   */
  readonly check?: boolean;

  /**
   * Without a terminal to ask on, how long to wait for a newly published package to appear before failing
   *
   * @remarks
   * Option `--wait-minutes`.
   *
   * @defaultValue `10`
   */
  readonly waitMinutes?: number;
}

/**
 * Input for `mike-north-tools skill-audit`: Scan a skills folder for secrets before it is committed
 *
 * @remarks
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
