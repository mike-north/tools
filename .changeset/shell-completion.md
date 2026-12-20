---
"mike-north-tools": minor
"@mike-north-tools/cli": minor
---

Add `mntools completion <bash|zsh|fish>`, which prints a tab-completion script for commands, nested groups, options and enum values. `createCli` generates it from the command definitions, so every command completes without extra work, and reserves `completion` and `help` as top-level command names. A CLI built with `createCli` that already has a top-level command or group with either name must rename it.
