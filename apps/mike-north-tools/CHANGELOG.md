# mike-north-tools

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
