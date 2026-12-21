// Generated from the command definitions by `pnpm generate`. Do not edit.

/**
 * Input for `mntools doctor`: Show which copy of the CLI is running and how it was chosen
 *
 * @remarks
 * Use when a command behaves unlike its docs, when a project pins a different version, or to check whether an agent was detected and which output format is the default.
 *
 * Reports the running version and install location, whether a global install handed off to a project's pinned copy, and whether an agent was detected (which makes TOON the default output format).
 *
 * @example
 * Prints the report as text, or as TOON when an agent runs it.
 * ```sh
 * mntools doctor
 * ```
 *
 * @example
 * Prints the report as JSON.
 * ```sh
 * mntools doctor --format json
 * ```
 *
 * @public
 */
export type DoctorInput = Record<string, never>;

/**
 * Input for `mntools layers check`: Check that no package depends on its own layer or a higher one
 *
 * @remarks
 * Use when a workspace is split into layers (low-level packages below higher-level ones) and a new or changed dependency must not point sideways or up, in CI, a git hook, or after editing a package.json.
 *
 * Reads the layers from .package-layers.yml and the dependencies each workspace package declares in its package.json (dependencies, devDependencies, peerDependencies, optionalDependencies), and reports every dependency on a package in the same layer or a higher one. Packages in no layer also fail, so a new package cannot escape the rules. Private packages count; the workspace root does not. Read only; it works without syncpack. Exits 0 when every dependency points to a lower layer, 1 when one does not, 2 on a usage error.
 *
 * The layers file lists layers lowest first, each with package-name globs:
 *
 * layers:
 *   - name: foundation
 *     packages: ["\@acme/types", "\@acme/util-*"]
 *   - name: app
 *     packages: ["\@acme/app-*"]
 *
 * A package may depend only on packages in a lower layer. Depending on its own layer is not allowed: if a package needs a sibling, the sibling belongs in a lower layer, which makes a new layer. A layer never has to depend on the one below it. Globs match package names with path.matchesGlob, so "*" does not cross the "/" of a scope: use "\@scope/*" or "**". A package must match only one layer.
 *
 * @example
 * Checks every workspace package against the layers in .package-layers.yml.
 * ```sh
 * mntools layers check
 * ```
 *
 * @example
 * Uses another layers file, tolerates packages in no layer, and prints JSON.
 * ```sh
 * mntools layers check --file docs/layers.yml --allow-unlayered --format json
 * ```
 *
 * @public
 */
export interface LayersCheckInput {
  /**
   * File that declares the layers, relative to the workspace root
   *
   * @remarks
   * Option `--file`.
   *
   * @defaultValue `".package-layers.yml"`
   */
  readonly file?: string;

  /**
   * Report packages in no layer without failing. By default each one fails the check
   *
   * @remarks
   * Option `--allow-unlayered`.
   *
   * @defaultValue `false`
   */
  readonly allowUnlayered?: boolean;
}

/**
 * Input for `mntools layers ensure-syncpack`: Make syncpack ban dependencies on the same layer or a higher one
 *
 * @remarks
 * Use when a workspace declares package layers and syncpack lint should enforce them, after adding a package or changing the layers file.
 *
 * Writes into the syncpack config one banned-dependency version group per layer, so `syncpack lint` reports any dependency from a package to its own layer or a higher one. Groups are labeled "package-layers:" and replaced on every run; other groups are kept, and the generated ones go first because syncpack applies the first group that matches. Package names are listed in full, so rerun it when packages are added or the layers file changes. Edits a JSON syncpack config (.syncpackrc.json or .syncpackrc, created if there is none). Do not run `syncpack fix` over banned groups blindly: it deletes the banned dependency from package.json. Exits 0 when the config already holds the groups (or was updated), 1 with --dry-run when it would change, 2 on a usage error.
 *
 * The layers file lists layers lowest first, each with package-name globs:
 *
 * layers:
 *   - name: foundation
 *     packages: ["\@acme/types", "\@acme/util-*"]
 *   - name: app
 *     packages: ["\@acme/app-*"]
 *
 * A package may depend only on packages in a lower layer. Depending on its own layer is not allowed: if a package needs a sibling, the sibling belongs in a lower layer, which makes a new layer. A layer never has to depend on the one below it. Globs match package names with path.matchesGlob, so "*" does not cross the "/" of a scope: use "\@scope/*" or "**". A package must match only one layer.
 *
 * @example
 * Updates the syncpack config so it bans upward and sideways dependencies for the layers in .package-layers.yml.
 * ```sh
 * mntools layers ensure-syncpack
 * ```
 *
 * @example
 * Reports whether config/syncpack.json is out of date, writing nothing.
 * ```sh
 * mntools layers ensure-syncpack --dry-run --syncpack-config config/syncpack.json
 * ```
 *
 * @public
 */
export interface LayersEnsureSyncpackInput {
  /**
   * File that declares the layers, relative to the workspace root
   *
   * @remarks
   * Option `--file`.
   *
   * @defaultValue `".package-layers.yml"`
   */
  readonly file?: string;

  /**
   * Syncpack JSON config to edit. Default: .syncpackrc.json or .syncpackrc, created if neither exists
   *
   * @remarks
   * Option `--syncpack-config`.
   */
  readonly syncpackConfig?: string;

  /**
   * Report what would change; write nothing
   *
   * @remarks
   * Option `--dry-run`.
   *
   * @defaultValue `false`
   */
  readonly dryRun?: boolean;
}

/**
 * Input for `mntools npm bootstrap`: Make sure workspace packages exist on npm
 *
 * @remarks
 * Use when a new public package in the monorepo has never been published and needs its name on the npm registry before trusted publishing or the first release, or to check which packages are still missing.
 *
 * Publishes a placeholder (0.0.0-development.0) for each named package, or with --all for each public workspace package, that is not on npm yet, so later releases, and trusted publishing, can use the name. Packages already on npm are skipped. Publishes one package at a time, since npm needs the terminal for 2FA, but starts watching the registry for each package as soon as it is published, so waiting overlaps with the publishes that follow. Waits until the registry serves a real version for every package; the 0.0.0-stage stub the registry creates at the start of a first publish does not count. Logs in to npm in the browser if needed. npm runs attached to the terminal, so its browser login and 2FA prompts work. Safe to re-run. Exits 0 when every package is on npm, 1 when one is not (with --dry-run, when one would be created), 2 on a usage error.
 *
 * @example
 * Publishes a placeholder for every public workspace package that is not on npm yet.
 * ```sh
 * mntools npm bootstrap --all
 * ```
 *
 * @example
 * Lists which public workspace packages are on npm and which would be created, publishing nothing.
 * ```sh
 * mntools npm bootstrap --all --dry-run
 * ```
 *
 * @example
 * Publishes a placeholder for \@scope/new-lib only, under the next dist-tag.
 * ```sh
 * mntools npm bootstrap @scope/new-lib --tag next
 * ```
 *
 * @public
 */
export interface NpmBootstrapInput {
  /**
   * Names of the packages to act on. Put them before options that take several values
   *
   * @remarks
   * Positional argument 1 (variadic).
   *
   * @defaultValue `[]`
   */
  readonly packages?: readonly string[];

  /**
   * Act on every public workspace package; those already on npm are skipped. Without it, name the packages
   *
   * @remarks
   * Option `--all`.
   *
   * @defaultValue `false`
   */
  readonly all?: boolean;

  /**
   * Dist-tag for the placeholder, so the latest tag is left to real releases
   *
   * @remarks
   * Option `--tag`.
   *
   * @defaultValue `"development"`
   */
  readonly tag?: string;

  /**
   * Report what would be published; publish nothing
   *
   * @remarks
   * Option `--dry-run`.
   *
   * @defaultValue `false`
   */
  readonly dryRun?: boolean;

  /**
   * Without a terminal to ask on, how long to wait for a new package to appear before failing
   *
   * @remarks
   * Option `--wait-minutes`.
   *
   * @defaultValue `10`
   */
  readonly waitMinutes?: number;
}

/**
 * Input for `mntools npm trust ensure`: Make sure packages trust a CI workflow to publish them
 *
 * @remarks
 * Use when setting up npm trusted publishing for a package, adding a second publishing workflow, or checking that packages trust the workflow that releases them.
 *
 * For each named package (or every public workspace package with --all) that is on npm, makes sure a trusted publisher exists for the given CI workflow (default release.yml) in the repository (default: from package.json repository), and verifies it with npm trust list. A matching configuration, with the same repository, workflow file and environment, counts as done; a different one is left in place and the new one is added beside it. Nothing is revoked. Packages not on npm yet are reported; run `npm bootstrap` first. Needs npm 11.15 or later; an older npm runs through npx npm\@latest. Exits 0 when every package is trusted, 1 when one is not or failed, 2 on a usage error.
 *
 * @example
 * Makes every public workspace package trust this repository's release.yml workflow.
 * ```sh
 * mntools npm trust ensure --all
 * ```
 *
 * @example
 * Reports which packages already trust release.yml and which would get it, changing nothing.
 * ```sh
 * mntools npm trust ensure --all --dry-run
 * ```
 *
 * @example
 * Makes \@scope/new-lib trust two workflows in acme/tools, both running in the npm environment.
 * ```sh
 * mntools npm trust ensure @scope/new-lib --repository acme/tools --workflow release.yml canary.yml --environment npm
 * ```
 *
 * @public
 */
export interface NpmTrustEnsureInput {
  /**
   * Names of the packages to act on. Put them before options that take several values
   *
   * @remarks
   * Positional argument 1 (variadic).
   *
   * @defaultValue `[]`
   */
  readonly packages?: readonly string[];

  /**
   * Act on every public workspace package. Without it, name the packages
   *
   * @remarks
   * Option `--all`.
   *
   * @defaultValue `false`
   */
  readonly all?: boolean;

  /**
   * CI provider of the trusted publisher
   *
   * @remarks
   * Option `--provider`.
   *
   * @defaultValue `"github"`
   */
  readonly provider?: "github";

  /**
   * Repository (owner/name) to trust. Default: each package's package.json repository, then the workspace root's
   *
   * @remarks
   * Option `--repository`.
   */
  readonly repository?: string;

  /**
   * Workflow file under .github/workflows that publishes; repeat for several, each gets its own trusted publisher
   *
   * @remarks
   * Option `--workflow`.
   *
   * @defaultValue `["release.yml"]`
   */
  readonly workflow?: readonly string[];

  /**
   * GitHub Actions environment the publishing job runs in
   *
   * @remarks
   * Option `--environment`.
   */
  readonly environment?: string;

  /**
   * Report what would be added; add nothing. Never logs in or prompts, so it needs an existing npm login
   *
   * @remarks
   * Option `--dry-run`.
   *
   * @defaultValue `false`
   */
  readonly dryRun?: boolean;
}

/**
 * Input for `mntools release check-first-stable`: Check that no package goes from 0.x to 1.0 by accident
 *
 * @remarks
 * Use when a pull request, version PR or release could move a package out of 0.x, such as a changeset with a major bump, and in CI before anything is published. Not for versions that are already stable.
 *
 * Compares each public workspace package's version with the base (the commit where this branch left the repository's default branch, or --base) and fails when a package goes from 0.x to 1.0 or later, or a new package starts at 1.0 or later. Also reads .changeset/*.md and fails when a changeset asks for a major bump on a package still on 0.x, since versioning it would produce 1.0.0. A package named with --allow may go stable. Reads git history, so in CI check out with fetch-depth: 0. Changesets `fixed`, `linked` and `ignore` groups are not read, so a major bump that drags a group of 0.x packages to 1.0.0 is only caught in the version PR, by the version comparison. After a merge, pass the commit before the push as --base, since the branch point of the default branch is itself. Exits 0 when no unallowed package goes stable, 1 when one does, 2 on a usage error.
 *
 * @example
 * Fails if this branch takes any workspace package from 0.x to 1.0 or later, or has a major changeset for a 0.x package.
 * ```sh
 * mntools release check-first-stable
 * ```
 *
 * @example
 * Compares against origin/release and lets \@scope/core go stable.
 * ```sh
 * mntools release check-first-stable --base origin/release --allow @scope/core
 * ```
 *
 * @public
 */
export interface ReleaseCheckFirstStableInput {
  /**
   * A package that may go stable in this change; repeat for several
   *
   * @remarks
   * Option `--allow`.
   *
   * @defaultValue `[]`
   */
  readonly allow?: readonly string[];

  /**
   * Git ref or commit to compare against. Default: the repository's default branch (origin/HEAD, else origin/main or main)
   *
   * @remarks
   * Option `--base`.
   */
  readonly base?: string;
}

/**
 * Input for `mntools sarif merge`: Merge SARIF reports into one file with repo-relative paths
 *
 * @remarks
 * Use when several tools or jobs each wrote a SARIF report (or an ESLint JSON report) and one file is needed, for example for a single GitHub Code Scanning upload with paths that do not depend on the CI runner.
 *
 * Reads each report, which is a SARIF log from any tool or an ESLint JSON report (plain, or with metadata), and writes one SARIF 2.1.0 file. Runs of the same tool and analysis category (automationDetails.id) are combined, with rule metadata, artifacts and indexes merged and findings and invocations kept; runs whose rules live in tool extensions are kept apart; runs of different tools stay separate runs. Every file path is rewritten relative to the repository root (the workspace root found from the current folder, else the current folder, or --root); a relative path in a report is resolved against its uriBaseId when that is a file: URI, otherwise against that root (or, with --relative-to report, the folder holding that report; a warning says when a report outside the root has such paths), URI-encoded, and a path outside the root is an error. ESLint messages that are fatal and have no rule (parse errors) get the rule eslint/parse-error. If any report is missing or unreadable, nothing is written and an older output file is removed, so a partial analysis cannot be uploaded as a complete one. Exits 0 when the file was written, 2 on a usage error or missing report. To run a script in every monorepo package and merge what each writes, use `sarif monorepo-merge` instead.
 *
 * @example
 * Merges two SARIF reports into all.sarif, with paths relative to the workspace root.
 * ```sh
 * mntools sarif merge a.sarif b.sarif --output all.sarif
 * ```
 *
 * @example
 * Converts an ESLint JSON report, merges it with a CodeQL SARIF report, and makes paths relative to the current folder.
 * ```sh
 * mntools sarif merge eslint-web.json codeql.sarif --root .
 * ```
 *
 * @example
 * Merges per-package reports whose relative paths are relative to each package, so src/index.ts becomes packages/a/src/index.ts.
 * ```sh
 * mntools sarif merge packages/a/eslint.sarif packages/b/eslint.sarif --relative-to report
 * ```
 *
 * @public
 */
export interface SarifMergeInput {
  /**
   * SARIF or ESLint JSON report files to merge. Put them before options that take a value
   *
   * @remarks
   * Positional argument 1 (variadic).
   */
  readonly reports: readonly string[];

  /**
   * File to write, relative to the current folder
   *
   * @remarks
   * Option `--output`.
   *
   * @defaultValue `"merged.sarif"`
   */
  readonly output?: string;

  /**
   * Folder that file paths are made relative to, and that relative paths in the reports are taken to be relative to. Default: the workspace root, else the current folder
   *
   * @remarks
   * Option `--root`.
   */
  readonly root?: string;

  /**
   * What a relative path with no base in a report is relative to: the root, or the folder holding that report (for per-package reports written inside each package)
   *
   * @remarks
   * Option `--relative-to`.
   *
   * @defaultValue `"root"`
   */
  readonly relativeTo?: "root" | "report";
}

/**
 * Input for `mntools sarif monorepo-merge`: Run a script in every package and merge its reports as SARIF
 *
 * @remarks
 * Use when a monorepo's packages each lint or scan with their own script (such as check:eslint) and one complete SARIF file is wanted, for example for a single GitHub Code Scanning upload, while the script's pass or fail status is kept.
 *
 * Runs the script in every workspace package that defines it (the workspace root only in a repo that is not a workspace, since a root script usually fans out to the packages), with the package manager the repo uses (from package.json packageManager or the lockfile, or --package-manager). Each run is told where to write its report: the script arguments are --script-arg, and %report% stands for that package's report path (default: ESLint's --format=json-with-metadata --output-file=%report%). The reports, SARIF or ESLint JSON, are merged as `sarif merge` does, with paths relative to the workspace root (a relative path in a package's report is relative to that package). A script that fails does not stop the others; its status is kept and the command exits with 1. If any package wrote no report, nothing is written, an older output file is removed, and the command exits 1. Exits 0 when every script passed and the file was written, 2 on a usage error.
 *
 * @example
 * Runs check:eslint in every package that has it, writes the combined ESLint findings to .sarif/eslint.sarif, and exits 1 if any lint run failed.
 * ```sh
 * mntools sarif monorepo-merge --output .sarif/eslint.sarif
 * ```
 *
 * @example
 * Runs npm run scan --sarif-out=<report> in each package with a scan script and merges the SARIF files they write.
 * ```sh
 * mntools sarif monorepo-merge --script scan --script-arg --sarif-out=%report% --package-manager npm
 * ```
 *
 * @public
 */
export interface SarifMonorepoMergeInput {
  /**
   * package.json script to run in each package that has it
   *
   * @remarks
   * Option `--script`.
   *
   * @defaultValue `"check:eslint"`
   */
  readonly script?: string;

  /**
   * Argument passed to the script; repeat for several. %report% becomes the path the package must write its report to
   *
   * @remarks
   * Option `--script-arg`.
   *
   * @defaultValue `["--format=json-with-metadata","--output-file=%report%"]`
   */
  readonly scriptArg?: readonly string[];

  /**
   * File to write, relative to the current folder
   *
   * @remarks
   * Option `--output`.
   *
   * @defaultValue `"merged.sarif"`
   */
  readonly output?: string;

  /**
   * Package manager that runs the script. Default: from package.json packageManager or the lockfile
   *
   * @remarks
   * Option `--package-manager`.
   */
  readonly packageManager?: "pnpm" | "npm" | "yarn" | "bun";
}

/**
 * Input for `mntools skill-audit`: Scan a skills folder for secrets before it is committed
 *
 * @remarks
 * Use when adding or editing agent skills (.claude/skills or similar), before committing or publishing them, or in a pre-commit hook or CI job that guards a skills folder.
 *
 * Scans every file under a skills folder (default .claude/skills) for secrets, with rules from mazen160/secrets-patterns-db fetched at a pinned commit and cached per user, never written to the repo. Findings name the file, line and rule, never the matched text. Binary files, files over 512 KB, .git and node_modules are skipped. With --transient, also asks a model to flag task lists, dated status and other transient wording in the Markdown; those are warnings only. Exits 0 when clean, 1 when a possible secret is found, 2 on a usage or runtime error, including when the rules cannot be fetched.
 *
 * @example
 * Scans .claude/skills with the high-confidence rules at the pinned commit.
 * ```sh
 * mntools skill-audit
 * ```
 *
 * @example
 * Scans ./skills with medium- and high-confidence rules and prints JSON.
 * ```sh
 * mntools skill-audit skills --min-confidence medium --format json
 * ```
 *
 * @example
 * Also flags transient content with a model, and prints GitHub workflow annotations.
 * ```sh
 * mntools skill-audit --transient --format github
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

/**
 * Input for `mntools standards check`: Check a project against shared standards
 *
 * @remarks
 * Use when checking a repository for drift from the shared project standards, locally or in CI.
 *
 * Checks the project against shared standards without changing it. Run from the project root or pass --root. Exits 0 when no errors are found, 1 when findings include errors, and 2 on usage or runtime errors.
 *
 * @example
 * Checks the current repository and prints findings.
 * ```sh
 * mntools standards check
 * ```
 *
 * @example
 * Checks another project and prints a SARIF log.
 * ```sh
 * mntools standards check --root ../project --format sarif
 * ```
 *
 * @public
 */
export interface StandardsCheckInput {
  /**
   * Project root (defaults to the current directory)
   *
   * @remarks
   * Option `--root`.
   */
  readonly root?: string;
}

/**
 * Input for `mntools tsconfig ensure-paths`: Make each package's tsconfig resolve its workspace dependencies to their declaration rollup
 *
 * @remarks
 * Use when TypeScript packages in a monorepo should type-check against the alpha (or beta, public) declaration rollup of the workspace packages they depend on, after adding a dependency between workspace packages or changing an API Extractor config.
 *
 * For each workspace package with a tsconfig, sets compilerOptions.paths so every workspace package it declares as a dependency (dependencies, devDependencies, peerDependencies, optionalDependencies) maps to that package's declaration rollup for the chosen release tag. The rollup path comes from the dependency's own API Extractor config (dtsRollup, with extends and <projectFolder>, <packageName>, <unscopedPackageName> resolved), so it is wherever API Extractor writes it. Only declared dependencies get a path, so a package cannot import a workspace package it does not depend on, and a package never gets a path for itself. Comments in the tsconfig are kept. Entries keyed by anything other than a workspace package name are never touched. A path for a workspace package the package does not declare is reported as undeclared and removed only with --prune. A dependency with no rollup configured is an error, never a guess, unless --skip-without-rollup. paths are written relative to compilerOptions.baseUrl when the tsconfig sets one. A tsconfig that is not valid JSON is reported and left unchanged. The paths object may be reformatted (tabs or two spaces, as the file uses). Exits 0 when every path holds (or was written), 1 when one is wrong, missing, undeclared or an error (with --dry-run, when a write would be needed), 2 on a usage error.
 *
 * @example
 * Points every package's tsconfig paths at the alpha rollups of the workspace packages it depends on.
 * ```sh
 * mntools tsconfig ensure-paths
 * ```
 *
 * @example
 * Reports which paths in each tsconfig.build.json would change to the public rollups, writing nothing.
 * ```sh
 * mntools tsconfig ensure-paths --rollup public --tsconfig tsconfig.build.json --dry-run
 * ```
 *
 * @example
 * Also removes paths for workspace packages a package no longer depends on.
 * ```sh
 * mntools tsconfig ensure-paths --prune
 * ```
 *
 * @public
 */
export interface TsconfigEnsurePathsInput {
  /**
   * tsconfig file to edit in each package, relative to the package. Packages without it are skipped
   *
   * @remarks
   * Option `--tsconfig`.
   *
   * @defaultValue `"tsconfig.json"`
   */
  readonly tsconfig?: string;

  /**
   * Which declaration rollup to point at, as API Extractor names them: alpha, beta, public or untrimmed
   *
   * @remarks
   * Option `--rollup`.
   *
   * @defaultValue `"alpha"`
   */
  readonly rollup?: "alpha" | "beta" | "public" | "untrimmed";

  /**
   * API Extractor config file, relative to each package. Default: config/api-extractor.json, then api-extractor.json
   *
   * @remarks
   * Option `--api-extractor-config`.
   */
  readonly apiExtractorConfig?: string;

  /**
   * Skip a dependency whose API Extractor config writes no such rollup (a private app or test package) instead of failing
   *
   * @remarks
   * Option `--skip-without-rollup`.
   *
   * @defaultValue `false`
   */
  readonly skipWithoutRollup?: boolean;

  /**
   * Also remove paths for workspace packages the package does not declare as dependencies
   *
   * @remarks
   * Option `--prune`.
   *
   * @defaultValue `false`
   */
  readonly prune?: boolean;

  /**
   * Report what would change; write nothing
   *
   * @remarks
   * Option `--dry-run`.
   *
   * @defaultValue `false`
   */
  readonly dryRun?: boolean;
}
