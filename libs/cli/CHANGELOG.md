# @mike-north-tools/cli

## 0.3.0

### Minor Changes

- aef9b32: Plainer errors and help. A missing required argument now says `reports: required, but not given` and points to `--help`, instead of dumping a raw validation error. `mntools --help | head` no longer crashes with an EPIPE stack trace. `--format` help now says which format is the default here and for whom, and `--skill` output explains TOON. Top-level help gains a "Start here" list (`startHere` option on `createCli`). Commands can declare `since`, which the README table and command pages show.

## 0.2.0

### Minor Changes

- cbfb09d: Add `mike-north-tools npm bootstrap` (publishes a placeholder for workspace packages that are not on npm, waits until the registry serves them) and `mike-north-tools npm trust ensure` (adds a GitHub Actions trusted publisher per workflow file, beside any existing ones). `@mike-north-tools/cli` gains `defineCommandGroup` for nested subcommands (`bin <group> <command>`).
- d682d20: Add `mntools completion <bash|zsh|fish>`, which prints a tab-completion script for commands, nested groups, options and enum values. `createCli` generates it from the command definitions, so every command completes without extra work, and reserves `completion` and `help` as top-level command names. A CLI built with `createCli` that already has a top-level command or group with either name must rename it.

## 0.1.0

### Minor Changes

- e0050fa: First release: the `mike-north-tools` bin with local-first handoff and `doctor`, and `@mike-north-tools/cli` with `defineCommand` / `createCli`.
- 6a78f63: Add `mike-north-tools skill-audit`: scans a skills folder for secrets with rules from secrets-patterns-db at a pinned commit, with an optional model check for transient content. `@mike-north-tools/cli` commands can now add their own output formats (with an environment-based default), set the exit code for thrown errors, and log status lines to stderr.
- a8c2752: Commands and the CLI now require `useWhen` text ("Use when …"). Top-level `--help` lists each command as its summary plus `useWhen`, so it works as the activation surface for agents.
