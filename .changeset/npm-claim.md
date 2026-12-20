---
"mike-north-tools": minor
"@mike-north-tools/cli": minor
---

Add `mike-north-tools npm claim`: publishes a placeholder for every unclaimed public workspace package, waits until the registry serves it, and with `--add-trusted-publisher` adds and verifies a GitHub Actions trusted publisher. `@mike-north-tools/cli` gains `defineCommandGroup` for nested subcommands (`bin <group> <command>`).
