# mike-north-tools

## 0.4.0

### Minor Changes

- 00e1e5b: Add a read-only standards check with human, JSON, TOON, and SARIF output.

### Patch Changes

- aef9b32: Plainer errors and help. A missing required argument now says `reports: required, but not given` and points to `--help`, instead of dumping a raw validation error. `mntools --help | head` no longer crashes with an EPIPE stack trace. `--format` help now says which format is the default here and for whom, and `--skill` output explains TOON. Top-level help gains a "Start here" list (`startHere` option on `createCli`). Commands can declare `since`, which the README table and command pages show.
- e254729: `mntools npm bootstrap` stops polling the registry when a later publish fails, so the process exits. Registry lookups use plain `npm`, run a few at a time, and a failed lookup counts as "not visible yet". Background polls no longer print into npm's prompts, and the no-terminal `--wait-minutes` counts from the first publish.
- aef9b32: `sarif merge` no longer silently puts per-package findings at the repo root. A report outside the root with relative paths and no base now produces a warning, and `--relative-to report` resolves such paths against the folder holding each report. `sarif merge --help` points to `sarif monorepo-merge`.
- aef9b32: Make `npm trust ensure --dry-run` strictly read-only and non-interactive: it never logs in, opens a browser or asks for 2FA, and fails fast with a clear message when it cannot read the trust state. npm calls now time out with a clear message instead of hanging.
- Updated dependencies [aef9b32]
  - @mike-north-tools/cli@0.3.0

## 0.3.0

### Minor Changes

- acfe225: `mntools npm bootstrap` now watches the registry for each placeholder as soon as it is published, while the next one is still publishing, so the wait no longer adds up per package. Its selector is `--all`, the same as `npm trust ensure` (it replaces `--all-missing-packages`).
- 7f8319b: Add `mntools layers check` and `mntools layers ensure-syncpack`, which keep workspace packages depending only on lower layers declared in `.package-layers.yml`, and `mntools tsconfig ensure-paths`, which points each package's tsconfig `paths` at the declaration rollups (alpha by default) of the workspace packages it declares as dependencies.
- 9f684f4: Add `mntools sarif merge` (merges SARIF reports from any tool, or ESLint JSON reports, into one file with paths relative to the repo root) and `mntools sarif monorepo-merge` (runs a script such as `check:eslint` in every workspace package, merges the reports it writes, keeps the script's exit status, and writes nothing if any package's report is missing).

## 0.2.0

### Minor Changes

- cbfb09d: Add `mike-north-tools npm bootstrap` (publishes a placeholder for workspace packages that are not on npm, waits until the registry serves them) and `mike-north-tools npm trust ensure` (adds a GitHub Actions trusted publisher per workflow file, beside any existing ones). `@mike-north-tools/cli` gains `defineCommandGroup` for nested subcommands (`bin <group> <command>`).
- ff0ef3a: Add `mntools release check-first-stable`, which fails when a change would take a workspace package from 0.x to 1.0 or later: a package whose version crosses 1.0 against the base, a new package that starts at 1.0, or a changeset with a `major` bump on a 0.x package. `--allow <package>` lets a named package go stable on purpose.
- e440e7d: Rename the installed command from `mike-north-tools` to `mntools`. The npm package is still `mike-north-tools`, so `npm install -g mike-north-tools` and `npx mike-north-tools skill-audit` keep working (a package with one bin runs it whatever its name). The old `mike-north-tools` bin is not kept as an alias. Global installs hand off to a project's local copy only when that copy also ships the `mntools` bin.
- d682d20: Add `mntools completion <bash|zsh|fish>`, which prints a tab-completion script for commands, nested groups, options and enum values. `createCli` generates it from the command definitions, so every command completes without extra work, and reserves `completion` and `help` as top-level command names. A CLI built with `createCli` that already has a top-level command or group with either name must rename it.

### Patch Changes

- Updated dependencies [cbfb09d]
- Updated dependencies [d682d20]
  - @mike-north-tools/cli@0.2.0

## 0.1.0

### Minor Changes

- e0050fa: First release: the `mike-north-tools` bin with local-first handoff and `doctor`, and `@mike-north-tools/cli` with `defineCommand` / `createCli`.
- 6a78f63: Add `mike-north-tools skill-audit`: scans a skills folder for secrets with rules from secrets-patterns-db at a pinned commit, with an optional model check for transient content. `@mike-north-tools/cli` commands can now add their own output formats (with an environment-based default), set the exit code for thrown errors, and log status lines to stderr.

### Patch Changes

- a8c2752: Commands and the CLI now require `useWhen` text ("Use when …"). Top-level `--help` lists each command as its summary plus `useWhen`, so it works as the activation surface for agents.
- Updated dependencies [e0050fa]
- Updated dependencies [6a78f63]
- Updated dependencies [a8c2752]
  - @mike-north-tools/cli@0.1.0
