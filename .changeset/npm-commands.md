---
"mike-north-tools": minor
"@mike-north-tools/cli": minor
---

Add `mike-north-tools npm bootstrap` (publishes a placeholder for workspace packages that are not on npm, waits until the registry serves them) and `mike-north-tools npm trust ensure` (adds a GitHub Actions trusted publisher per workflow file, beside any existing ones). `@mike-north-tools/cli` gains `defineCommandGroup` for nested subcommands (`bin <group> <command>`).
