# Agent guide for mike-north/tools

## What this repo is for

`mike-north-tools` (bin: `mntools`) replaces hard-coded, repo-specific scripts with reusable commands that work across many projects. A command earns its place by working beyond the narrowest case anyone can imagine today.

- Design from the problem, not from an existing script. When a command starts from one of Mike's scripts or skills, work out what outcome the script was after, then design a command with the right semantics for that outcome. Do not port the script line by line.
- Parameterize every repo-specific value: repository, workflow file, branch, registry, paths, package names. Detect a sensible default from the project (package.json, git remote, workspace config) and accept an option that overrides it.
- Support the second case. If a thing can exist more than once (trusted publishers, workflows, registries, packages), the command adds one without assuming it is the only one, and it never removes others unless asked.
- No assumptions about the package manager, CI provider or repo layout beyond what the command reads from the project.
- Commands are idempotent. Running one again when the outcome already holds changes nothing and says so.

## Designing a command

Read the `cli-command-design` skill (`.claude/skills/cli-command-design/SKILL.md`) before adding, renaming or reshaping a command, its arguments or its flags.

## Repo conventions

The README's "Command conventions" section covers `defineCommand`, `useWhen`, examples, `--skill`, output formats and `pnpm check`.
